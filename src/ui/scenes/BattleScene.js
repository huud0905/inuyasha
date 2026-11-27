/**
 * BattleScene.js
 * Sân khấu hiển thị đồ họa chiến đấu trực quan 2 phe (Người chơi bên Trái vs Kẻ địch bên Phải).
 * Hỗ trợ Spine animation, thanh HP/Rage, Floating Damage Text, điều khiển tốc độ/auto và bảng tổng kết trận đấu.
 */

import { UIHelper } from '../utils/UIHelper.js';
import { BattleEngine } from '../../core/BattleEngine.js';

export class BattleScene {
  /**
   * @param {Object} options
   * @param {HTMLElement} options.container Container chứa màn hình chiến đấu
   * @param {Object} options.assetManager Trình quản lý tài sản
   * @param {SpineManager} options.spineManager Trình quản lý Spine
   * @param {AudioManager} options.audioManager Trình quản lý âm thanh
   * @param {Array} options.playerTeam Đội hình người chơi
   * @param {Array} options.enemyTeam Đội hình kẻ địch
   * @param {Function} options.onBattleEnd Callback khi trận đấu kết thúc (isWin, data)
   */
  constructor({ container, assetManager, spineManager, audioManager, playerTeam = [], enemyTeam = [], onBattleEnd } = {}) {
    this.container = container || document.body;
    this.assets = assetManager;
    this.spineManager = spineManager;
    this.audio = audioManager;
    this.onBattleEnd = onBattleEnd;

    this.engine = new BattleEngine(playerTeam, enemyTeam);
    this.combatantsViews = new Map(); // Lưu view/DOM của từng đấu sĩ theo id

    this.speedMultiplier = 1;
    this.isAuto = false;
    this.isSkipped = false;
    this.isSimulationRunning = false;

    this.dom = {};
  }

  /**
   * Khởi tạo và hiển thị sân khấu chiến đấu
   */
  async init() {
    return this.render();
  }

  destroy() {
    this.isSimulationRunning = false;
    this.container.innerHTML = '';
  }

  async render() {
    this.container.innerHTML = '';

    // 1. Giao diện gốc BattleScene
    const root = UIHelper.createElement('div', {
      class: 'battle-scene',
      style: `
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
        font-family: 'InuFont', Arial, sans-serif;
        background: #111 url('res/map/changjing_baitiangushi_zhongjing.jpg') center/cover no-repeat;
        user-select: none;
      `
    });

    // 2. Lớp phủ tối nhẹ để làm nổi bật nhân vật
    const overlay = UIHelper.createElement('div', {
      style: 'position: absolute; inset: 0; background: rgba(0,0,0,0.35); pointer-events: none;'
    });
    root.appendChild(overlay);

    // 3. Thanh điều khiển trên đỉnh (Top Battle Controls)
    const topBar = UIHelper.createElement('div', {
      style: `
        position: absolute;
        top: 15px;
        left: 20px;
        right: 20px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        z-index: 20;
      `
    });

    this.dom.roundLabel = UIHelper.createElement('div', {
      style: 'color: #ffd700; font-size: 18px; font-weight: bold; text-shadow: 0 2px 4px rgba(0,0,0,0.8);'
    }, `Hiệp ${this.engine.round}/30`);

    const controlsRight = UIHelper.createElement('div', { style: 'display: flex; gap: 10px;' });

    this.dom.speedBtn = UIHelper.createElement('button', {
      class: 'battle-ctrl-btn',
      style: 'background: rgba(0,0,0,0.6); border: 1px solid #d4af37; color: #fff; padding: 6px 14px; border-radius: 4px; cursor: pointer; font-weight: bold;',
      onclick: () => this.toggleSpeed()
    }, 'Tốc độ x1');

    this.dom.autoBtn = UIHelper.createElement('button', {
      class: 'battle-ctrl-btn',
      style: 'background: rgba(0,0,0,0.6); border: 1px solid #d4af37; color: #fff; padding: 6px 14px; border-radius: 4px; cursor: pointer; font-weight: bold;',
      onclick: () => this.toggleAuto()
    }, 'Tự động: Tắt');

    const skipBtn = UIHelper.createElement('button', {
      class: 'battle-ctrl-btn',
      style: 'background: rgba(184,46,46,0.8); border: 1px solid #e74c3c; color: #fff; padding: 6px 14px; border-radius: 4px; cursor: pointer; font-weight: bold;',
      onclick: () => this.skipBattle()
    }, 'Bỏ Qua');

    controlsRight.appendChild(this.dom.speedBtn);
    controlsRight.appendChild(this.dom.autoBtn);
    controlsRight.appendChild(skipBtn);

    topBar.appendChild(this.dom.roundLabel);
    topBar.appendChild(controlsRight);
    root.appendChild(topBar);

    // 4. Khu vực sân đấu chứa các đấu sĩ
    const arenaArea = UIHelper.createElement('div', {
      style: 'position: absolute; inset: 60px 20px 20px 20px; display: flex; justify-content: space-between; align-items: center;'
    });

    // Vùng Người chơi (Trái) & Kẻ địch (Phải)
    const playerSideContainer = UIHelper.createElement('div', {
      style: 'position: relative; width: 45%; height: 100%;'
    });
    const enemySideContainer = UIHelper.createElement('div', {
      style: 'position: relative; width: 45%; height: 100%;'
    });

    arenaArea.appendChild(playerSideContainer);
    arenaArea.appendChild(enemySideContainer);
    root.appendChild(arenaArea);

    this.dom.playerSide = playerSideContainer;
    this.dom.enemySide = enemySideContainer;

    // Lớp chứa Floating Damage Text
    const fxLayer = UIHelper.createElement('div', {
      style: 'position: absolute; inset: 0; pointer-events: none; z-index: 50;'
    });
    root.appendChild(fxLayer);
    this.dom.fxLayer = fxLayer;

    this.container.appendChild(root);

    // Phát nhạc chiến đấu
    try {
      if (this.audio?.playBGM) this.audio.playBGM('res/music/music_battle_common.mp3');
      else if (this.audio?.playBgm) this.audio.playBgm('res/music/music_battle_common.mp3');
    } catch (_) {}

    // Khởi tạo hiển thị các nhân vật trên sàn đấu
    this.initCombatantsUI();

    // Bắt đầu vòng lặp chiến đấu
    this.startBattleLoop();
  }

  /**
   * Khởi tạo giao diện cho từng đấu sĩ dựa trên vị trí (pos 0-5)
   */
  initCombatantsUI() {
    const combatants = this.engine.getCombatants();

    // Tọa độ định vị tương đối cho hàng trước và hàng sau
    // Người chơi: hàng trước x=380 (~65%), hàng sau x=220 (~35%) trong container
    // Kẻ địch: hàng trước x=300 (~35%), hàng sau x=460 (~65%) trong container
    combatants.forEach(c => {
      const isPlayer = c.side === 'player';
      const isFront = c.pos >= 0 && c.pos <= 2;
      const rowIdx = c.pos % 3; // 0, 1, 2 tương ứng 3 hàng dọc (trên, giữa, dưới)

      // Phân bổ vị trí Y đều nhau: 15%, 50%, 85%
      const topPercents = ['15%', '50%', '85%'];
      const leftPercent = isPlayer ? (isFront ? '65%' : '30%') : (isFront ? '30%' : '65%');

      const wrapper = UIHelper.createElement('div', {
        id: `combatant_${c.id}`,
        style: `
          position: absolute;
          left: ${leftPercent};
          top: ${topPercents[rowIdx]};
          transform: translate(-50%, -50%);
          display: flex;
          flex-direction: column;
          align-items: center;
          transition: transform 0.3s ease, opacity 0.5s ease;
          z-index: ${isFront ? 10 : 5};
        `
      });

      // Tên & Cấp độ
      const nameTag = UIHelper.createElement('div', {
        style: 'font-size: 11px; color: #fff; background: rgba(0,0,0,0.6); padding: 2px 6px; border-radius: 3px; margin-bottom: 4px; white-space: nowrap; border: 1px solid rgba(212,175,55,0.4);'
      }, `${c.name}`);
      wrapper.appendChild(nameTag);

      // Thanh HP Bar
      const hpBarBg = UIHelper.createElement('div', {
        style: 'width: 70px; height: 8px; background: #333; border-radius: 4px; overflow: hidden; border: 1px solid #555; margin-bottom: 2px;'
      });
      const hpBarFill = UIHelper.createElement('div', {
        id: `hp_${c.id}`,
        style: 'width: 100%; height: 100%; background: #2ecc71; transition: width 0.3s ease, background 0.3s ease;'
      });
      hpBarBg.appendChild(hpBarFill);
      wrapper.appendChild(hpBarBg);

      // Thanh Rage Bar
      const rageBarBg = UIHelper.createElement('div', {
        style: 'width: 70px; height: 5px; background: #333; border-radius: 3px; overflow: hidden; border: 1px solid #444; margin-bottom: 6px;'
      });
      const rageBarFill = UIHelper.createElement('div', {
        id: `rage_${c.id}`,
        style: 'width: 50%; height: 100%; background: #d4af37; transition: width 0.3s ease;'
      });
      rageBarBg.appendChild(rageBarFill);
      wrapper.appendChild(rageBarBg);

      // Spine View / Mô hình nhân vật
      const canvas = UIHelper.createElement('canvas', {
        width: '120',
        height: '120',
        style: 'width: 90px; height: 90px; pointer-events: none;'
      });
      wrapper.appendChild(canvas);

      // Khởi tạo Spine adapter view
      let spineView = null;
      if (this.spineManager) {
        spineView = this.spineManager.createView({ canvas, width: 120, height: 120 });
        if (c.skelPath && c.atlasPath) {
          spineView.loadSpine(c.skelPath, c.atlasPath).then(() => {
            spineView.playAnimation('idle', true);
          });
        }
      }

      const targetContainer = isPlayer ? this.dom.playerSide : this.dom.enemySide;
      targetContainer.appendChild(wrapper);

      this.combatantsViews.set(c.id, {
        wrapper,
        hpFill: hpBarFill,
        rageFill: rageBarFill,
        spineView,
        canvas
      });
    });
  }

  /**
   * Cập nhật trạng thái hiển thị của các đấu sĩ (HP, Rage, Dead)
   */
  updateCombatantsUI() {
    const combatants = this.engine.getCombatants();
    combatants.forEach(c => {
      const view = this.combatantsViews.get(c.id);
      if (!view) return;

      // Cập nhật thanh HP
      const hpPercent = Math.max(0, (c.hp / c.maxHp) * 100);
      view.hpFill.style.width = `${hpPercent}%`;
      if (hpPercent > 50) {
        view.hpFill.style.background = '#2ecc71';
      } else if (hpPercent > 20) {
        view.hpFill.style.background = '#f1c40f';
      } else {
        view.hpFill.style.background = '#e74c3c';
      }

      // Cập nhật thanh Rage
      const ragePercent = Math.max(0, (c.rage / 100) * 100);
      view.rageFill.style.width = `${ragePercent}%`;
      if (c.rage >= 100) {
        view.rageFill.style.boxShadow = '0 0 8px #ffd700';
      } else {
        view.rageFill.style.boxShadow = 'none';
      }

      // Nếu chết
      if (c.isDead) {
        view.wrapper.style.opacity = '0.2';
        view.wrapper.style.filter = 'grayscale(100%)';
        view.wrapper.style.transform += ' scale(0.9)';
      }
    });
  }

  /**
   * Hiển thị số sát thương bay lên (Floating Damage Text)
   */
  showFloatingText(targetId, text, type = 'normal') {
    const view = this.combatantsViews.get(targetId);
    if (!view || !this.dom.fxLayer) return;

    const rect = view.canvas.getBoundingClientRect();
    const parentRect = this.dom.fxLayer.getBoundingClientRect();

    const x = rect.left - parentRect.left + rect.width / 2;
    const y = rect.top - parentRect.top;

    let color = '#fff';
    let fontSize = '16px';
    let fontWeight = 'normal';

    if (type === 'crit') {
      color = '#f1c40f';
      fontSize = '22px';
      fontWeight = 'bold';
      text = `Chí Mạng! -${text}`;
    } else if (type === 'skill') {
      color = '#9b59b6';
      fontSize = '20px';
      fontWeight = 'bold';
      text = `Tuyệt Kỹ! -${text}`;
    } else {
      color = '#e74c3c';
      text = `-${text}`;
    }

    const floatEl = UIHelper.createElement('div', {
      style: `
        position: absolute;
        left: ${x}px;
        top: ${y}px;
        color: ${color};
        font-size: ${fontSize};
        font-weight: ${fontWeight};
        text-shadow: 0 2px 4px rgba(0,0,0,0.9);
        pointer-events: none;
        transition: transform 0.8s ease-out, opacity 0.8s ease-out;
        transform: translate(-50%, 0);
        z-index: 60;
      `
    }, text);

    this.dom.fxLayer.appendChild(floatEl);

    requestAnimationFrame(() => {
      floatEl.style.transform = `translate(-50%, -45px) scale(1.1)`;
      floatEl.style.opacity = '0';
    });

    setTimeout(() => {
      if (floatEl.parentNode) {
        floatEl.parentNode.removeChild(floatEl);
      }
    }, 800);
  }

  /**
   * Chạy vòng lặp diễn hoạt trận đấu theo từng log sự kiện của Engine
   */
  async startBattleLoop() {
    this.isSimulationRunning = true;
    // Chạy engine mô phỏng toàn bộ trận đấu trước để lấy danh sách logs chuẩn xác
    const fullResult = this.engine.simulateFullBattle();
    const logs = fullResult.logs;

    // Reset lại engine state về đầu để diễn hoạt từng bước
    this.engine = new BattleEngine(
      this.engine.getCombatants().filter(c => c.side === 'player'),
      this.engine.getCombatants().filter(c => c.side === 'enemy')
    );

    let logIndex = 0;

    const processNextLog = async () => {
      if (this.isSkipped || this.engine.isOver || logIndex >= logs.length) {
        this.finishBattle();
        return;
      }

      const log = logs[logIndex++];
      this.engine.round = log.round;
      if (this.dom.roundLabel) {
        this.dom.roundLabel.textContent = `Hiệp ${this.engine.round}/30`;
      }

      // Cập nhật thủ công trạng thái combatants theo log
      const actor = this.engine.getCombatants().find(c => c.id === log.actorId);
      const target = this.engine.getCombatants().find(c => c.id === log.targetId);

      if (actor && target) {
        // Hiệu ứng hành động: Lướt nhẹ về phía trước
        const actorView = this.combatantsViews.get(actor.id);
        if (actorView) {
          const dir = actor.side === 'player' ? '15px' : '-15px';
          actorView.wrapper.style.transform = `translate(calc(-50% + ${dir}), -50%) scale(1.05)`;
          actorView.spineView?.playAnimation?.(log.isSkill ? 'skill' : 'attack', false);
        }

        // Âm thanh va chạm
        try {
          const sfx = log.isSkill ? 'res/music/105.mp3' : 'res/music/101.mp3';
          if (this.audio?.playSFX) this.audio.playSFX(sfx);
          else if (this.audio?.playSound) this.audio.playSound(sfx);
        } catch (_) {}

        await new Promise(r => setTimeout(r, 300 / this.speedMultiplier));

        // Trả actor về vị trí cũ
        if (actorView) {
          actorView.wrapper.style.transform = 'translate(-50%, -50%) scale(1)';
          actorView.spineView?.playAnimation?.('idle', true);
        }

        // Cập nhật HP & Rage trong engine state giả lập
        if (log.isSkill) {
          actor.rage = 0;
        } else {
          actor.rage = Math.min(100, actor.rage + 25);
        }
        target.rage = Math.min(100, target.rage + 10);
        target.hp = log.targetRemainingHp;
        if (log.isKill) target.isDead = true;

        this.updateCombatantsUI();

        // Hiển thị Floating Damage Text
        let dmgType = 'normal';
        if (log.isSkill) dmgType = 'skill';
        else if (log.isCrit) dmgType = 'crit';
        this.showFloatingText(target.id, log.damage.toLocaleString(), dmgType);

        // Hiệu ứng mục tiêu bị đánh (chớp đỏ / rung)
        const targetView = this.combatantsViews.get(target.id);
        if (targetView) {
          targetView.wrapper.style.filter = 'drop-shadow(0 0 8px red)';
          setTimeout(() => {
            targetView.wrapper.style.filter = target.isDead ? 'grayscale(100%)' : 'none';
          }, 200);
        }
      }

      const delay = this.isAuto ? 400 : 800;
      setTimeout(processNextLog, delay / this.speedMultiplier);
    };

    processNextLog();
  }

  /**
   * Thay đổi tốc độ x1 / x2
   */
  toggleSpeed() {
    if (this.speedMultiplier === 1) {
      this.speedMultiplier = 2;
      this.dom.speedBtn.textContent = 'Tốc độ x2';
      this.dom.speedBtn.style.borderColor = '#2ecc71';
    } else {
      this.speedMultiplier = 1;
      this.dom.speedBtn.textContent = 'Tốc độ x1';
      this.dom.speedBtn.style.borderColor = '#d4af37';
    }
  }

  /**
   * Bật / Tắt chế độ tự động
   */
  toggleAuto() {
    this.isAuto = !this.isAuto;
    if (this.isAuto) {
      this.dom.autoBtn.textContent = 'Tự động: Bật';
      this.dom.autoBtn.style.background = 'rgba(46,204,113,0.7)';
    } else {
      this.dom.autoBtn.textContent = 'Tự động: Tắt';
      this.dom.autoBtn.style.background = 'rgba(0,0,0,0.6)';
    }
  }

  /**
   * Bỏ qua trận đấu và xem kết quả ngay lập tức
   */
  skipBattle() {
    this.isSkipped = true;
    // Chạy phần còn lại của engine đến cùng
    while (!this.engine.isOver) {
      this.engine.executeRound();
    }
    this.updateCombatantsUI();
    this.finishBattle();
  }

  /**
   * Kết thúc trận đấu và hiển thị Modal Tổng Kết
   */
  finishBattle() {
    if (this.modalShown) return;
    this.modalShown = true;

    const isWin = this.engine.isWin;

    // Dừng nhạc chiến trường, phát nhạc thắng/thua
    try {
      this.audio?.stopBGM?.() || this.audio?.stopBgm?.();
      const resultMusic = isWin ? 'res/music/music_battle_win.mp3' : 'res/music/music_battle_lost.mp3';
      if (this.audio?.playSFX) this.audio.playSFX(resultMusic);
      else if (this.audio?.playSound) this.audio.playSound(resultMusic);
    } catch (_) {}

    // Tạo Modal Tổng Kết Trận Đấu
    const modalOverlay = UIHelper.createElement('div', {
      style: `
        position: absolute;
        inset: 0;
        background: rgba(0,0,0,0.8);
        display: flex;
        justify-content: center;
        align-items: center;
        z-index: 100;
        animation: fadeIn 0.3s ease;
      `
    });

    const modalBox = UIHelper.createElement('div', {
      style: `
        width: 420px;
        background: linear-gradient(135deg, #1c1926, #2d263b);
        border: 2px solid ${isWin ? '#d4af37' : '#7f8c8d'};
        border-radius: 12px;
        padding: 30px;
        text-align: center;
        box-shadow: 0 10px 30px rgba(0,0,0,0.8);
        color: #fff;
      `
    });

    // Tiêu đề
    const titleColor = isWin ? '#ffd700' : '#95a5a6';
    const titleText = isWin ? 'CHIẾN THẮNG' : 'THẤT BẠI';
    const title = UIHelper.createElement('h2', {
      style: `color: ${titleColor}; font-size: 28px; margin-bottom: 10px; text-shadow: 0 2px 4px rgba(0,0,0,0.8);`
    }, titleText);
    modalBox.appendChild(title);

    const subTitle = UIHelper.createElement('p', {
      style: 'font-size: 14px; color: #aaa; margin-bottom: 20px;'
    }, isWin ? 'Quái vật đã bị tiêu diệt hoàn toàn!' : 'Đội hình của bạn đã ngã xuống...');
    modalBox.appendChild(subTitle);

    if (isWin) {
      // Đánh giá sao (1-3 sao giả định ngẫu nhiên hoặc dựa trên số tướng sống)
      const aliveCount = this.engine.getCombatants().filter(c => c.side === 'player' && !c.isDead).length;
      const starsCount = aliveCount >= 3 ? 3 : aliveCount >= 1 ? 2 : 1;

      const starsContainer = UIHelper.createElement('div', {
        style: 'font-size: 28px; color: #ffd700; margin-bottom: 20px; letter-spacing: 5px;'
      }, '★'.repeat(starsCount) + '☆'.repeat(3 - starsCount));
      modalBox.appendChild(starsContainer);

      // Phần thưởng nhận được
      const rewardsBox = UIHelper.createElement('div', {
        style: 'background: rgba(0,0,0,0.4); border: 1px solid #444; border-radius: 8px; padding: 12px; margin-bottom: 25px;'
      });
      rewardsBox.innerHTML = `
        <div style="font-size: 13px; color: #d4af37; margin-bottom: 8px; font-weight: bold;">PHẦN THƯỞNG NHẬN ĐƯỢC</div>
        <div style="display: flex; justify-content: space-around; font-size: 13px; color: #fff;">
          <div>💰 Bạc: <span style="color: #2ecc71;">+5,000</span></div>
          <div>✨ EXP: <span style="color: #3498db;">+1,200</span></div>
        </div>
      `;
      modalBox.appendChild(rewardsBox);
    }

    // Nút hành động
    const btnContainer = UIHelper.createElement('div', {
      style: 'display: flex; justify-content: center; gap: 15px;'
    });

    const confirmBtn = UIHelper.createElement('button', {
      style: `
        background: ${isWin ? 'linear-gradient(to bottom, #f1c40f, #d4af37)' : 'linear-gradient(to bottom, #7f8c8d, #34495e)'};
        color: #111;
        border: none;
        padding: 10px 25px;
        font-size: 16px;
        font-weight: bold;
        border-radius: 6px;
        cursor: pointer;
        box-shadow: 0 4px 10px rgba(0,0,0,0.4);
      `,
      onclick: () => {
        modalOverlay.remove();
        if (typeof this.onBattleEnd === 'function') {
          this.onBattleEnd(isWin, { round: this.engine.round });
        }
      }
    }, isWin ? 'Xác Nhận' : 'Khiêu Chiến Lại');

    btnContainer.appendChild(confirmBtn);
    modalBox.appendChild(btnContainer);

    modalOverlay.appendChild(modalBox);
    this.container.appendChild(modalOverlay);
  }
}

export default BattleScene;
