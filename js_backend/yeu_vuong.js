import { loadCfg } from "./runtime_env.js";

// Đánh kiểu Kho Báu Bí Ẩn: trong trận boss 999.999.999 máu nên không chết giữa chừng, đánh nhẹ, đủ 30 hiệp;
// hết trận mới lấy sát thương trừ vào máu boss ở màn ngoài.
export const FIGHT_HP = 999999999;
// Một đòn thường lấy khoảng 5% máu một tướng; chiêu cuối, kể cả bạo kích, không quá 8% máu của tướng yếu nhất
const HIT = 0.05;
const CAP = 0.08;
// rounds: máu ở màn ngoài bằng bấy nhiêu hiệp sát thương của đội (đủ 30 hiệp gây được 17-37), nên một trận là hạ được
// na, ra: mã đòn thường và chiêu cuối (không dùng chiêu cộng thẳng 10-20 triệu sát thương của bản cũ)
const BOSS = {
  12010050: { rounds: 15, na: 1001050, ra: 1002111 },
  12010055: { rounds: 18, na: 1001154, ra: 1002154 },
  12010054: { rounds: 18, na: 1001164, ra: 1002164 }
};

const BOSS_DEF = 100;

const factor = (id) => Number(loadCfg("AttackModel.json")?.items?.[id]?.factor) / 1e4 || 1;
const num = (v) => Number(v) || 0;

function damagePerRound(team) {
  let sum = 0;
  for (const h of team) {
    const cri = Math.min(0.85, Math.max(0, num(h.CRI) / 1e4));
    const k = (1 + num(h.DAMADDR) / 1e4) * (1 + cri * 0.5);
    const hit = (f) => Math.max(num(h.AP) - BOSS_DEF, num(h.AP) * 0.1) * f * k + num(h.DAMADD);
    sum += hit(factor(h.NAId)) * 0.6 + hit(factor(h.RAId)) * 0.4;
  }
  return sum;
}

export function tuneBoss(fighters, modelId) {
  const team = (fighters || []).filter((h) => h && h.HeroModelId && num(h.HP) > 0);
  const cfg = BOSS[modelId];
  if (!cfg || team.length === 0) return null;

  const need = (h, share, f) => num(h.DEF) + (share * num(h.HP) + num(h.DAMCUT)) / (f * Math.max(0.2, 1 - num(h.DAMCUTR) / 1e4));
  const share = HIT * Math.pow(team.length / 6, 1.5);

  let sumNeed = 0;
  let minLim = Infinity;

  for (const h of team) {
    sumNeed += need(h, share, factor(cfg.na));
    const limVal = need(h, CAP, factor(cfg.ra) * 1.5 * 1.25);
    if (limVal < minLim) minLim = limVal;
  }

  const avg = sumNeed / team.length;
  const lim = minLim;

  return {
    hp: Math.max(500, Math.trunc(damagePerRound(team) * cfg.rounds)),
    ap: Math.max(30, Math.trunc(Math.min(avg, lim))),
    def: BOSS_DEF,
    na: cfg.na,
    ra: cfg.ra
  };
}
