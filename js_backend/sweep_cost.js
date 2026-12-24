import { get_goods_qty, spend_resource_str } from "./rpc_common.js";

const SWEEP_TOKEN_MODEL = 16050011;

export function charge_sweep(conn, player_id, fights, perFight, consumeType, ctx) {
  const n = Math.max(0, Math.trunc(Number(fights) || 0));
  const unit = Math.max(1, Math.trunc(Number(perFight) || 1));
  if (n <= 0) return [true, {}, ""];

  const have = Math.max(0, Math.trunc(Number(get_goods_qty(conn, player_id, SWEEP_TOKEN_MODEL)) || 0));
  const covered = Math.min(n, Math.floor(have / unit));
  const short = n - covered;
  if (short > 0 && Number(consumeType) !== 3) {
    return [false, {}, "Không đủ Lệnh Liên Chiến!"];
  }

  const parts = [];
  if (covered > 0) parts.push(`1605,${SWEEP_TOKEN_MODEL},${covered * unit}`);
  if (short > 0) parts.push(`1111,0,${short * unit}`);
  if (parts.length === 0) return [true, {}, ""];

  const [ok, avatar, msg] = spend_resource_str(conn, player_id, parts.join("||"), ctx);
  if (!ok) {
    const errMsg = short > 0 ? "Không đủ Kim Cương hoặc Lệnh Liên Chiến!" : (msg || "Không đủ Lệnh Liên Chiến!");
    return [false, {}, errMsg];
  }
  return [true, avatar || {}, ""];
}
