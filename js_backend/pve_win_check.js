import * as mp from "./multiplayer_store.js";
import { recordError } from "./error_log.js";

// Dự phòng khi bộ chấm không trả lời: nới tay để không từ chối nhầm người thắng thật
const VERIFY_TOLERANCE = 1.3;
const VERIFY_FAP_TRUST = 0.8;

// Trận thắng do máy người chơi báo lên có đáng tin không (Mộ Thần Binh, Ải Tinh Anh)
export function trustClaimedWin({ playerId, mode, tagMatches, buildFight, source, message, detail = {} }) {
    const pid = String(playerId);
    const certainLoss = globalThis.__INU_PVP_JUDGE__?.certainLoss?.(pid, mode) === true;
    if (!certainLoss && tagMatches && globalThis.__INU_PVP_JUDGE__?.verdict(pid, mode) === 1) return true;
    const fight = buildFight();
    const obj = fight?.FightObjs?.[0];
    if (!obj) return true;
    const metric = (list) => list.reduce((s, h) => s + (Number(h?.HP) || 0) + (Number(h?.AP) || 0) * 10 + (Number(h?.DEF) || 0) * 10, 0);
    const own = obj.Heros.slice(0, 6), foe = obj.Heros.slice(6, 12);
    const ownFap = metric(own), foeFap = metric(foe);
    if (!certainLoss && ownFap >= foeFap * VERIFY_FAP_TRUST) return true;
    const boosted = own.map(h => h && h.HeroModelId ? { ...h, HP: h.HP * VERIFY_TOLERANCE, AP: h.AP * VERIFY_TOLERANCE } : h);
    if (!certainLoss && mp.simulateQuickPvpTeams(boosted, foe, obj.TeamData?.[0]?.Fsp ?? 0, obj.TeamData?.[1]?.Fsp ?? 0, ownFap, foeFap, { unlimitedRounds: true })) return true;
    const suc_doi = Math.trunc(ownFap);
    const suc_quai = Math.trunc(foeFap);
    const cham_lai = globalThis.__INU_PVP_JUDGE__?.explain?.(pid, mode) ?? null;
    recordError({ kind: "tran_tu_choi", playerId: pid, source, message, detail: { ...detail, suc_doi, suc_quai, cham_lai } });
    return false;
}
