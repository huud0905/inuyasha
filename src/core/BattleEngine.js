/**
 * BattleEngine.js
 * Động cơ tính toán logic trận đấu theo lượt (Turn-based combat).
 * Hoàn toàn độc lập với UI, dùng để mô phỏng toàn bộ trận đấu hoặc từng bước.
 */

export class BattleEngine {
  /**
   * Khởi tạo trận đấu
   * @param {Array} playerTeam Mảng danh sách tướng của người chơi (tối đa 6)
   * @param {Array} enemyTeam Mảng danh sách quái/boss của địch (tối đa 6)
   */
  constructor(playerTeam = [], enemyTeam = []) {
    this.maxRounds = 30;
    this.round = 1;
    this.isOver = false;
    this.isWin = false;
    this.logs = [];

    // Chuẩn hóa và khởi tạo dữ liệu chiến đấu cho từng đấu sĩ
    this.combatants = [];

    let pId = 1;
    playerTeam.forEach((p, idx) => {
      const combatant = {
        id: p.id || `player_${pId++}`,
        name: p.name || 'Nhân vật',
        side: 'player',
        pos: typeof p.pos === 'number' ? p.pos : idx,
        maxHp: p.maxHp || p.hp || 1000,
        hp: p.hp || p.maxHp || 1000,
        atk: p.atk || 100,
        def: p.def || 20,
        speed: p.speed || 50,
        critRate: p.critRate !== undefined ? p.critRate : 0.15,
        rage: p.rage !== undefined ? p.rage : 50,
        isDead: false,
        skelPath: p.skelPath || '',
        atlasPath: p.atlasPath || '',
        avatar: p.avatar || ''
      };
      this.combatants.push(combatant);
    });

    let eId = 1;
    enemyTeam.forEach((e, idx) => {
      const combatant = {
        id: e.id || `enemy_${eId++}`,
        name: e.name || 'Quái vật',
        side: 'enemy',
        pos: typeof e.pos === 'number' ? e.pos : idx,
        maxHp: e.maxHp || e.hp || 800,
        hp: e.hp || e.maxHp || 800,
        atk: e.atk || 90,
        def: e.def || 15,
        speed: e.speed || 45,
        critRate: e.critRate !== undefined ? e.critRate : 0.15,
        rage: e.rage !== undefined ? e.rage : 50,
        isDead: false,
        skelPath: e.skelPath || '',
        atlasPath: e.atlasPath || '',
        avatar: e.avatar || ''
      };
      this.combatants.push(combatant);
    });
  }

  /**
   * Lấy toàn bộ danh sách đấu sĩ
   */
  getCombatants() {
    return this.combatants;
  }

  /**
   * Kiểm tra điều kiện kết thúc trận đấu
   */
  checkGameOver() {
    const alivePlayers = this.combatants.filter(c => c.side === 'player' && !c.isDead);
    const aliveEnemies = this.combatants.filter(c => c.side === 'enemy' && !c.isDead);

    if (aliveEnemies.length === 0) {
      this.isOver = true;
      this.isWin = true;
      return true;
    }
    if (alivePlayers.length === 0) {
      this.isOver = true;
      this.isWin = false;
      return true;
    }
    if (this.round > this.maxRounds) {
      this.isOver = true;
      this.isWin = false; // Hết 30 hiệp mà địch chưa chết hết -> phe thủ thắng
      return true;
    }
    return false;
  }

  /**
   * Tìm mục tiêu tấn công theo quy tắc hàng trước / hàng sau
   * @param {string} attackerSide "player" hoặc "enemy"
   * @returns {Object|null} Mục tiêu được chọn
   */
  findTarget(attackerSide) {
    const enemySide = attackerSide === 'player' ? 'enemy' : 'player';
    const enemies = this.combatants.filter(c => c.side === enemySide && !c.isDead);
    if (enemies.length === 0) return null;

    // Phân loại hàng trước (pos 0-2) và hàng sau (pos 3-5)
    const frontEnemies = enemies.filter(c => c.pos >= 0 && c.pos <= 2);
    const backEnemies = enemies.filter(c => c.pos >= 3 && c.pos <= 5);

    const targetPool = frontEnemies.length > 0 ? frontEnemies : backEnemies;
    // Ngẫu nhiên trong pool mục tiêu hợp lệ
    const randomIndex = Math.floor(Math.random() * targetPool.length);
    return targetPool[randomIndex];
  }

  /**
   * Mô phỏng toàn bộ trận đấu từ đầu tới cuối
   */
  simulateFullBattle() {
    while (!this.isOver) {
      this.executeRound();
    }
    return {
      isWin: this.isWin,
      rounds: this.round,
      logs: this.logs
    };
  }

  /**
   * Thực hiện 1 hiệp đấu (Round)
   */
  executeRound() {
    if (this.isOver) return;

    // Lấy danh sách đấu sĩ còn sống, sắp xếp theo speed giảm dần
    const activeCombatants = this.combatants
      .filter(c => !c.isDead)
      .sort((a, b) => b.speed - a.speed);

    for (const actor of activeCombatants) {
      if (actor.isDead) continue;
      if (this.checkGameOver()) break;

      const target = this.findTarget(actor.side);
      if (!target) break;

      let isSkill = false;
      let damage = 0;
      const isCrit = Math.random() < actor.critRate;

      // Kiểm tra nộ khí để tung tuyệt kỹ
      if (actor.rage >= 100) {
        isSkill = true;
        actor.rage = 0; // Tiêu hao toàn bộ nộ khí
        // Hệ số kỹ năng tuyệt kỹ: x2.2 sát thương đơn thể
        const rawDmg = actor.atk * 2.2;
        damage = Math.max(1, Math.round(rawDmg * (100 / (100 + target.def)) * (isCrit ? 1.5 : 1) * (0.95 + Math.random() * 0.1)));
      } else {
        // Đánh thường
        const rawDmg = actor.atk;
        damage = Math.max(1, Math.round(rawDmg * (100 / (100 + target.def)) * (isCrit ? 1.5 : 1) * (0.95 + Math.random() * 0.1)));
        // Người tấn công +25 Nộ khí
        actor.rage = Math.min(100, actor.rage + 25);
      }

      // Mục tiêu trúng đòn +10 Nộ khí
      target.rage = Math.min(100, target.rage + 10);

      // Cập nhật HP mục tiêu
      target.hp = Math.max(0, target.hp - damage);
      if (target.hp === 0) {
        target.isDead = true;
      }

      // Ghi nhận sự kiện log
      const logEntry = {
        round: this.round,
        actorId: actor.id,
        actorSide: actor.side,
        actorPos: actor.pos,
        targetId: target.id,
        targetSide: target.side,
        targetPos: target.pos,
        isSkill,
        isCrit,
        damage,
        targetRemainingHp: target.hp,
        isKill: target.isDead
      };
      this.logs.push(logEntry);

      if (this.checkGameOver()) break;
    }

    if (!this.isOver) {
      this.round++;
      this.checkGameOver();
    }
  }
}

export default BattleEngine;
