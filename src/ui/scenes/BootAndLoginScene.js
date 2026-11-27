/**
 * BootAndLoginScene.js
 * Quản lý luồng: Boot/Preload -> Login & Select Server -> Role Create (nếu tài khoản mới)
 * Sử dụng Vanilla JS ES Modules, tích hợp MockServer & AssetManager.
 */

import { MockServer } from '../../mock_server/MockServer.js';
import { AssetManager } from '../../core/AssetManager.js';
import { AudioManager } from '../../core/AudioManager.js';
import { UIHelper } from '../utils/UIHelper.js';

export class BootAndLoginScene {
    /**
     * @param {Object} options
     * @param {HTMLElement} options.uiLayer - Container #ui-layer
     * @param {HTMLElement} options.modalLayer - Container #modal-layer
     * @param {HTMLElement} options.toastLayer - Container #toast-layer
     * @param {Function} options.onLoginSuccess - Callback(userData) khi đăng nhập thành công
     */
    constructor({ uiLayer, modalLayer, toastLayer, onLoginSuccess }) {
        this.uiLayer = uiLayer;
        this.modalLayer = modalLayer;
        this.toastLayer = toastLayer;
        this.onLoginSuccess = onLoginSuccess;

        /** @type {'boot'|'login'|'createRole'} */
        this.state = 'boot';
        this.selectedServer = null;
        this.selectedHeroModelId = null; // 12010001 (Inuyasha) or 12010004 (Kagome)
        this.loadingProgress = 0;

        // DOM refs
        this.bootRoot = null;
        this.loginRoot = null;
        this.createRoleRoot = null;

        // Bind methods
        this.handleLogin = this.handleLogin.bind(this);
        this.handleCreateRole = this.handleCreateRole.bind(this);
        this.handleServerChange = this.handleServerChange.bind(this);
        this.handleHeroSelect = this.handleHeroSelect.bind(this);
        this.handleRandomName = this.handleRandomName.bind(this);
    }

    /** Khởi tạo scene, bắt đầu trạng thái Boot */
    async init() {
        this.renderBoot();
        await this.runBootSequence();
    }

    /* ============================================================
       STATE 1: BOOT / PRELOAD
       ============================================================ */
    renderBoot() {
        this.uiLayer.innerHTML = '';
        this.bootRoot = UIHelper.createElement('div', { class: 'scene-root boot-scene flex-center', style: 'flex-direction:column; gap:24px; padding:40px;' }, [
            UIHelper.createElement('div', { class: 'game-logo' }, [
                // Logo text fallback; replace with <img src="res/logo.png"> when asset ready
                UIHelper.createElement('h1', { style: 'font-size:48px; color:#d4af37; text-shadow:0 0 20px #d4af37, 0 4px 8px #000; letter-spacing:4px; margin:0;' }, 'InuYasha'),
                UIHelper.createElement('p', { style: 'font-size:16px; color:#b8a888; margin:8px 0 0; letter-spacing:2px;' }, 'WEB EDITION')
            ]),
            UIHelper.createElement('div', { class: 'loading-bar-container' }, [
                UIHelper.createElement('div', { class: 'loading-bar-fill', id: 'loading-bar-fill', style: 'width:0%;' })
            ]),
            UIHelper.createElement('p', { class: 'loading-text', id: 'loading-text' }, 'Đang khởi tạo...')
        ]);
        this.uiLayer.appendChild(this.bootRoot);
    }

    async runBootSequence() {
        const fillEl = document.getElementById('loading-bar-fill');
        const textEl = document.getElementById('loading-text');

        const updateProgress = (pct, msg) => {
            this.loadingProgress = Math.max(0, Math.min(100, pct));
            if (fillEl) fillEl.style.width = `${this.loadingProgress}%`;
            if (textEl) textEl.textContent = msg;
        };

        try {
            updateProgress(5, 'Đang nạp cấu hình...');
            await this.delay(200);

            updateProgress(15, 'Đang nạp tài nguyên đồ họa...');
            // AssetManager.preload returns promise, supports progress callback
            await AssetManager.preload({
                onProgress: (loaded, total) => {
                    const pct = 15 + Math.floor((loaded / total) * 60);
                    updateProgress(pct, `Đang tải tài nguyên... ${loaded}/${total}`);
                }
            });

            updateProgress(80, 'Đang kết nối máy chủ...');
            await this.delay(300);

            // Khởi tạo MockServer (đã tự intercept XMLHttpRequest/fetch)
            MockServer.init();
            await this.delay(100);

            updateProgress(100, 'Hoàn tất! Đang chuyển hướng...');
            await this.delay(300);

            this.transitionToLogin();
        } catch (err) {
            console.error('[BootAndLoginScene] Boot failed:', err);
            UIHelper.showToast(this.toastLayer, `Lỗi khởi động: ${err.message}`, 'error');
            updateProgress(100, 'Khởi động thất bại. Vui lòng tải lại trang.');
        }
    }

    /* ============================================================
       STATE 2: LOGIN & SELECT SERVER
       ============================================================ */
    transitionToLogin() {
        this.state = 'login';
        this.uiLayer.innerHTML = '';
        this.renderLogin();
    }

    renderLogin() {
        // Server list data (mock)
        const servers = [
            { id: 101, name: 'S1 - Khuyển Dạ Xoa', status: 'online', recommended: true },
            { id: 102, name: 'S2 - Thiết Toái Nha', status: 'online', recommended: false }
        ];

        this.loginRoot = UIHelper.createElement('div', { class: 'scene-root login-scene flex-center', style: 'flex-direction:column; gap:24px; padding:40px; max-width:480px; width:100%;' }, [
            UIHelper.createElement('h2', { class: 'modal-title', style: 'margin:0;' }, 'Đăng Nhập Game'),

            UIHelper.createElement('div', { class: 'form-group' }, [
                UIHelper.createElement('label', { class: 'form-label' }, 'Tên tài khoản'),
                UIHelper.createElement('input', { 
                    class: 'input-field', 
                    id: 'account-input', 
                    type: 'text', 
                    placeholder: 'Nhập tên tài khoản',
                    value: 'hiepkhach_01',
                    autocomplete: 'username'
                })
            ]),

            UIHelper.createElement('div', { class: 'form-group' }, [
                UIHelper.createElement('label', { class: 'form-label' }, 'Chọn máy chủ'),
                UIHelper.createElement('select', { 
                    class: 'select-field', 
                    id: 'server-select' 
                }, servers.map(s => UIHelper.createElement('option', { 
                    value: s.id, 
                    selected: s.recommended 
                }, s.name)))
            ]),

            UIHelper.createElement('button', { 
                class: 'btn btn-primary btn-large', 
                id: 'btn-enter-game',
                style: 'width:100%; margin-top:8px;'
            }, 'Vào Game')
        ]);

        this.uiLayer.appendChild(this.loginRoot);

        // Event listeners
        document.getElementById('btn-enter-game').addEventListener('click', this.handleLogin);
        document.getElementById('server-select').addEventListener('change', this.handleServerChange);
        // Set initial selected server
        this.selectedServer = parseInt(document.getElementById('server-select').value, 10);
    }

    async handleLogin() {
        const btn = document.getElementById('btn-enter-game');
        const accountInput = document.getElementById('account-input');
        const account = accountInput.value.trim();

        if (!account) {
            UIHelper.showToast(this.toastLayer, 'Vui lòng nhập tên tài khoản', 'error');
            accountInput.focus();
            return;
        }

        UIHelper.setButtonLoading(btn, true, 'Đang kết nối...');

        try {
            // Gọi MockServer Player.Login
            const res = await MockServer.send('Player.Login', { 
                account, 
                serverId: this.selectedServer 
            });

            if (res.Status !== 0) {
                throw new Error(res.Message || 'Đăng nhập thất bại');
            }

            const playerData = res.Value;
            // Phát âm thanh click
            AudioManager.playSFX('ui_click');

            if (playerData.IsNewPlayer === 1) {
                // Chuyển sang tạo nhân vật
                this.transitionToCreateRole(playerData);
            } else {
                // Đã có nhân vật -> vào game
                AudioManager.playBGM('bgm_main');
                this.onLoginSuccess(playerData);
            }
        } catch (err) {
            console.error('[BootAndLoginScene] Login error:', err);
            UIHelper.showToast(this.toastLayer, err.message, 'error');
        } finally {
            UIHelper.setButtonLoading(btn, false, 'Vào Game');
        }
    }

    handleServerChange(e) {
        this.selectedServer = parseInt(e.target.value, 10);
    }

    /* ============================================================
       STATE 3: CREATE ROLE (TẠO NHÂN VẬT)
       ============================================================ */
    transitionToCreateRole(basePlayerData) {
        this.state = 'createRole';
        this.basePlayerData = basePlayerData; // chứa PlayerId, Session, etc.
        this.uiLayer.innerHTML = '';
        this.renderCreateRole();
    }

    renderCreateRole() {
        const heroes = [
            { 
                modelId: 10001, 
                name: 'Inuyasha', 
                desc: 'Bán yêu mang huyết thống Đại Khuyển Yêu, sử dụng Thiết Toái Nha', 
                img: 'res/animation/hero_quanyecha.png'
            },
            { 
                modelId: 10002, 
                name: 'Kagome', 
                desc: 'Hậu duệ tu sĩ thời hiện đại, thiện xạ linh lực thanh tẩy', 
                img: 'res/animation/hero_gewei.png'
            }
        ];

        this.createRoleRoot = UIHelper.createElement('div', { class: 'scene-root create-role-scene flex-center', style: 'flex-direction:column; gap:20px; padding:30px; max-width:640px; width:100%;' }, [
            UIHelper.createElement('h2', { class: 'modal-title', style: 'margin:0;' }, 'Tạo Nhân Vật Mới'),

            UIHelper.createElement('p', { class: 'text-center', style: 'color:#b8a888; margin:0;' }, 'Chọn đại diện nhân vật của bạn'),

            UIHelper.createElement('div', { class: 'char-select-grid', id: 'char-grid' }, 
                heroes.map(h => this.createHeroCard(h))
            ),

            UIHelper.createElement('div', { class: 'form-group' }, [
                UIHelper.createElement('label', { class: 'form-label' }, 'Tên nhân vật (2-12 ký tự)'),
                UIHelper.createElement('div', { class: 'form-row' }, [
                    UIHelper.createElement('input', { 
                        class: 'input-field', 
                        id: 'role-name-input', 
                        type: 'text', 
                        maxlength: 12,
                        placeholder: 'Nhập tên hoặc bấm Ngẫu Nhiên',
                        autocomplete: 'off'
                    }),
                    UIHelper.createElement('button', { 
                        class: 'btn btn-secondary btn-small', 
                        id: 'btn-random-name',
                        style: 'height:46px; white-space:nowrap;'
                    }, 'Ngẫu Nhiên')
                ])
            ]),

            UIHelper.createElement('button', { 
                class: 'btn btn-primary btn-large', 
                id: 'btn-start-journey',
                style: 'width:100%; margin-top:8px;'
            }, 'Khởi Hành')
        ]);

        this.uiLayer.appendChild(this.createRoleRoot);

        // Default select first hero
        const firstCard = this.createRoleRoot.querySelector('.char-card');
        if (firstCard) firstCard.click();

        // Events
        document.getElementById('btn-random-name').addEventListener('click', this.handleRandomName);
        document.getElementById('btn-start-journey').addEventListener('click', this.handleCreateRole);
    }

    createHeroCard(hero) {
        return UIHelper.createElement('div', { 
            class: 'char-card', 
            'data-model-id': hero.modelId,
            tabindex: 0,
            role: 'button',
            'aria-label': `Chọn ${hero.name}`
        }, [
            UIHelper.createElement('img', { 
                class: 'char-card-img', 
                src: hero.img, 
                alt: hero.name,
                onerror: "(e)=>{e.target.style.display='none'; e.target.nextElementSibling.style.display='flex';}",
                style: 'display:block;'
            }),
            // Fallback khi chưa có ảnh
            UIHelper.createElement('div', { 
                class: 'flex-center', 
                style: 'width:100%; height:100%; background:linear-gradient(135deg,#1a1610,#0e0d13); display:none; color:#d4af37; font-size:28px; font-weight:bold; text-shadow:0 0 10px #d4af37;'
            }, hero.name.charAt(0)),
            UIHelper.createElement('div', { class: 'char-card-name' }, hero.name),
            UIHelper.createElement('div', { style: 'padding:0 12px 12px; font-size:12px; color:#8a7a5a; text-align:center; line-height:1.4;' }, hero.desc)
        ]);
    }

    handleHeroSelect(e) {
        const card = e.currentTarget;
        // Remove selected from siblings
        this.createRoleRoot.querySelectorAll('.char-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        this.selectedHeroModelId = parseInt(card.dataset.modelId, 10);
        AudioManager.playSFX('ui_select');
    }

    handleRandomName() {
        const prefixes = ['Huyền', 'Thiên', 'Vô', 'Đạo', 'Kiếm', 'Phong', 'Vân', 'Long', 'Hổ', 'Phượng', 'Lạc', 'Minh'];
        const suffixes = ['Kiếm', 'Đạo', 'Thiên', 'Vô', 'Cực', 'Chiến', 'Dương', 'Âm', 'Huyền', 'Vũ', 'Linh', 'Thần'];
        const mid = ['Thiên', 'Địa', 'Vũ', 'Trụ', 'Nhật', 'Nguyệt', 'Tinh', 'Hải', 'Sơn', 'Hà'];
        
        const type = Math.random();
        let name;
        if (type < 0.33) {
            name = `${prefixes[Math.floor(Math.random()*prefixes.length)]}${suffixes[Math.floor(Math.random()*suffixes.length)]}`;
        } else if (type < 0.66) {
            name = `${prefixes[Math.floor(Math.random()*prefixes.length)]}${mid[Math.floor(Math.random()*mid.length)]}${suffixes[Math.floor(Math.random()*suffixes.length)]}`;
        } else {
            name = `${prefixes[Math.floor(Math.random()*prefixes.length)]}${suffixes[Math.floor(Math.random()*suffixes.length)]}${Math.floor(Math.random()*100).toString().padStart(2,'0')}`;
        }
        
        const input = document.getElementById('role-name-input');
        input.value = name;
        input.focus();
        AudioManager.playSFX('ui_click');
    }

    async handleCreateRole() {
        const btn = document.getElementById('btn-start-journey');
        const nameInput = document.getElementById('role-name-input');
        const name = nameInput.value.trim();

        if (!name) {
            UIHelper.showToast(this.toastLayer, 'Vui lòng nhập tên nhân vật', 'error');
            nameInput.focus();
            return;
        }
        if (name.length < 2 || name.length > 12) {
            UIHelper.showToast(this.toastLayer, 'Tên phải từ 2-12 ký tự', 'error');
            nameInput.focus();
            return;
        }
        if (!this.selectedHeroModelId) {
            UIHelper.showToast(this.toastLayer, 'Vui lòng chọn nhân vật đại diện', 'error');
            return;
        }

        UIHelper.setButtonLoading(btn, true, 'Đang tạo nhân vật...');

        try {
            // Gọi MockServer Player.CreateRole (NewPlayer)
            const res = await MockServer.send('Player.CreateRole', { 
                name, 
                heroModelId: this.selectedHeroModelId,
                // Forward base player data (PlayerId, Session)
                ...this.basePlayerData
            });

            if (res.Status !== 0) {
                throw new Error(res.Message || 'Tạo nhân vật thất bại');
            }

            AudioManager.playSFX('ui_click');
            AudioManager.playBGM('bgm_main');

            // Merge created role info with base data
            const finalPlayerData = {
                ...this.basePlayerData,
                PlayerName: name,
                HeroModelId: this.selectedHeroModelId,
                IsNewPlayer: 0,
                Lv: 1,
                Gold: 100000,
                Diamond: 5000
            };

            this.onLoginSuccess(finalPlayerData);
        } catch (err) {
            console.error('[BootAndLoginScene] CreateRole error:', err);
            UIHelper.showToast(this.toastLayer, err.message, 'error');
        } finally {
            UIHelper.setButtonLoading(btn, false, 'Khởi Hành');
        }
    }

    /* ============================================================
       HELPERS
       ============================================================ */
    delay(ms) {
        return new Promise(r => setTimeout(r, ms));
    }
}
