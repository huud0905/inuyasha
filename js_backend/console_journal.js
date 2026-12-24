// Chốt chung: mọi dòng console.error / console.warn của máy chủ đều vào nhật ký lỗi, phân loại theo tiền tố.
// Thêm dòng báo lỗi mới ở bất kỳ đâu cũng tự được ghi, không cần sửa tệp này.
import { recordError } from "./error_log.js";

const WINDOW_MS = 10 * 60_000; // cùng một dòng lỗi chỉ ghi lại sau 10 phút, kèm số lần lặp
const MAX_KEYS = 2000;
const LIMIT_NORMAL = 40; // số dòng khác nhau tối đa mỗi 10 phút cho một nơi
const LIMIT_REWARD = 500;
const REWARD_KINDS = new Set(["mat_qua", "sot_thuong", "nap_tien"]);

// Các dòng đã được ghi riêng bằng recordError (tránh ghi hai lần) hoặc chỉ là thông tin bình thường.
const IGNORE = [
  /^\[grant_reward_list\] unsupported/,
  /^\[FightVerify\] story win rejected/,
  /^\[GDDH\] Lỗi (gửi thưởng (ngày|mùa|công hội)|đặt lại điểm) cho/,
  /^Lỗi gửi quà Đua Top /,
  /^\[Settle\]/,
  /^\[Fatal-Guard\]/,
  /^\[server\.js\] (Error handling request|Bad request)/,
  /^\[server_core\.js\] RPC 500 error/,
  /^\[(_safe_grant|_reward_result)\] grant_reward_list failed/,
  /^\[AUTH GUARD\] -1101/,
  /^\[NodeLease\] Standby: lease held by/,
  /^\[Turso\] (Batch flush failed, retrying once|Non-transient SQL error on)/,
  /^sql\.js: /,
  /Tailscale IPv4/,
];

// [mẫu, loại, nơi, giải thích] - dòng khớp đầu tiên được dùng
const RULES = [
  [/appendAuditLog error/, "may_chu", "Nhật ký quản trị", "Việc chính vẫn chạy, chỉ thiếu dòng ghi chép trong nhật ký quản trị."],
  [/^\[RPC UNHANDLED\]/, "lenh_la", "Lệnh game", "Game gọi một lệnh mà máy chủ chưa làm, người chơi có thể thấy tính năng không phản hồi."],
  [/^\[PvpJudge\]/, "tran_tu_choi", "Trận PvP", "Kết quả được tính theo máy chủ."],
  [/^\[FightVerify\]/, "tran_tu_choi", "Kiểm sát thương", "Sát thương báo lên vượt mức có thể đạt, máy chủ đã giảm lại."],
  [/^Failed to refund expired red bag/, "mat_qua", "Hoàn lì xì hết hạn", ""],
  [/^\[GuildFounding\]/, "mat_qua", "Quà lập công hội", ""],
  [/^\[(TimedRank|AdminEvents)\]/, "sot_thuong", "Sự kiện xếp hạng", ""],
  [/^\[GDDH\]/, "sot_thuong", "Võ Đấu", ""],
  [/^\[TopRank\]|Đua Top/, "sot_thuong", "Đua Top", ""],
  [/^\[RecruitRuns\]/, "sot_thuong", "Top Chiêu Mộ", ""],
  [/^settleBossWeek/, "sot_thuong", "Xếp hạng Yêu Vương tuần", ""],
  [/^settleBddWeek/, "sot_thuong", "Xếp hạng Mộ Thần Binh tuần", ""],
  [/^settleArenaDaily/, "sot_thuong", "Thưởng đấu trường ngày", ""],
  [/^compensateLostZhenjue/, "sot_thuong", "Bù Yêu Hồn", ""],
  [/^\[(SePay|PayOS|VietQR)/, "nap_tien", "Nạp tiền", "Kiểm tra mục Đối Soát Nạp xem người chơi đã được cộng chưa."],
  [/^\[Turso\] (Dropping|Bỏ)/, "luu_du_lieu", "Lưu dữ liệu", "Lệnh ghi này đã bị bỏ, có thể mất một phần dữ liệu."],
  [/^\[Turso\]/, "luu_du_lieu", "Lưu dữ liệu", "Chưa ghi được lên kho dữ liệu, máy chủ giữ trong bộ nhớ và tự thử lại."],
  [/^\[(PlayerSnapshot|PlayerSnapshotStore|GoodsHeal|SnapshotStore|SyncTurso|sync_turso|Turso Boot Catchup|Turso On-Demand|LoginGuard)\]/, "luu_du_lieu", "Hồ sơ người chơi", "Lỗi khi lưu hoặc nạp hồ sơ người chơi."],
  [/^\[(NodeLease|ClusterBalancer|SeqId|PlayerHistory|AccessLog|Ledger)\]/, "luu_du_lieu", "Lưu dữ liệu", ""],
  [/^\[InuYasha Web JS\] (Shutdown|Turso|Error during graceful|Failed to query|Post-pull)/, "luu_du_lieu", "Lưu dữ liệu", ""],
  [/^\[(WS|GodDomainWS|RedBagBroadcast)\]/, "may_chu", "Chat và kết nối trực tiếp", ""],
  [/^\[AUTH GUARD\]/, "may_chu", "Đăng nhập", "Máy gửi ID không khớp phiên đăng nhập: có thể là phiên cũ, cũng có thể là cố giả người khác."],
  [/^\[GuildState\]/, "may_chu", "Công hội", ""],
  [/^\[Portal\]/, "may_chu", "Trang web", ""],
  [/^\[SDK OTP\]/, "may_chu", "Gửi mã OTP", ""],
];

function toText(value) {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.message || String(value);
  if (value === null || typeof value !== "object") return String(value);
  try { return JSON.stringify(value); } catch { return String(value); }
}

export function classifyConsoleLine(args) {
  const parts = [];
  for (const arg of args) {
    const text = toText(arg);
    // Nhiều chỗ vừa ghép err.message vào câu vừa truyền cả đối tượng lỗi: không lặp lại hai lần.
    if (arg instanceof Error && text && parts.join(" ").includes(text)) continue;
    parts.push(text);
  }
  const raw = parts.join(" ");
  const lines = raw.split("\n");
  const line = lines[0].replace(/\s+/g, " ").trim();
  const rest = lines.slice(1);

  if (!line) return null;
  for (const ignorePattern of IGNORE) {
    if (ignorePattern.test(line)) return null;
  }

  let kind = "may_chu";
  let note = "";
  let source = "";

  const matchTag = line.match(/^\[(.*?)\]/);
  if (matchTag && matchTag[1]) {
    source = matchTag[1].slice(0, 40);
  } else {
    source = "Máy chủ";
  }

  for (const [pattern, ruleKind, ruleSource, ruleNote] of RULES) {
    if (pattern.test(line)) {
      kind = ruleKind;
      source = ruleSource;
      note = ruleNote;
      break;
    }
  }

  let playerId = "";
  const pidMatch = line.match(/(?<!\d)(00\d{13})(?!\d)/);
  if (pidMatch) {
    playerId = pidMatch[1];
  }

  let message = line;

  // Xử lý đặc biệt: RPC UNHANDLED
  if (/^\[RPC UNHANDLED\]/.test(line)) {
    const cmdMatch = line.match(/\]\s+([^\s(]+)/);
    const cmdName = cmdMatch ? cmdMatch[1] : "unknown";
    message = `Máy chủ chưa có lệnh: ${cmdName}`;
  }

  // Xử lý đặc biệt: PvpJudge
  if (/^\[PvpJudge\]/.test(line)) {
    try {
      const jsonStart = line.indexOf("{");
      if (jsonStart !== -1) {
        const obj = JSON.parse(line.slice(jsonStart));
        if (obj.mode === "story" || obj.mode === "bdd" || obj.mode === "elite") {
          return null;
        }
        if (obj.playerId) {
          playerId = String(obj.playerId);
        }
        const modeName = { pvp_inter: "đấu liên server", pvp: "đấu trường", gddh: "Võ Đấu" }[obj.mode] || obj.mode;
        if (line.includes("mismatch")) {
          const claimStr = obj.claim === 1 ? "thắng" : "thua";
          const verdictStr = obj.verdict === 1 ? "thắng" : "thua";
          message = `Máy người chơi báo ${claimStr}, máy chủ tính ${verdictStr} (${modeName})`;
        } else if (line.includes("replay rejected")) {
          message = `Máy chủ phát lại trận và không công nhận thắng (${modeName})`;
        }
      }
    } catch {}
  }

  let stackLines = [];
  const errArg = args.find(a => a instanceof Error);
  if (errArg && errArg.stack) {
    stackLines = errArg.stack.split("\n").slice(1, 6);
  } else if (rest.length > 0) {
    stackLines = rest.slice(0, 5);
  }
  const stackStr = stackLines.map(s => s.trim()).filter(Boolean).join(" | ");

  const detail = {};
  if (note) {
    detail.ghi_chu = note;
  }
  if (stackStr) {
    detail.stack = stackStr;
  }

  return {
    kind,
    source,
    playerId,
    message: message.slice(0, 500),
    detail,
  };
}

const repeats = new Map();
const volumes = new Map();

export function noteConsoleLine(level, args, nowMs = Date.now()) {
  const classified = classifyConsoleLine(args);
  if (!classified) return false;

  const { kind, source, playerId, message, detail } = classified;

  const textKey = REWARD_KINDS.has(kind) ? message : message.replace(/\d+/g, "#");
  // Mỗi lần tạm dừng hay phục hồi vì mất kho dữ liệu là một sự việc riêng, không gộp với lần trước.
  const eventKey = /^\[NodeLease\] (?:Tạm dừng|Phục hồi)/.test(message) ? `|${nowMs}` : "";
  const key = `${kind}|${source}|${playerId}|${textKey}${eventKey}`;

  const seen = repeats.get(key);
  if (seen && nowMs - seen.at < WINDOW_MS) {
    seen.extra += 1;
    return false;
  }

  const volKey = `${kind}|${source}`;
  let vol = volumes.get(volKey);
  if (!vol || nowMs - vol.at >= WINDOW_MS) {
    vol = { at: nowMs, n: 0 };
    volumes.set(volKey, vol);
  }
  vol.n += 1;

  const limit = REWARD_KINDS.has(kind) ? LIMIT_REWARD : LIMIT_NORMAL;
  if (vol.n > limit + 1) {
    return false;
  }
  if (vol.n === limit + 1) {
    recordError({
      kind,
      source,
      message: "Quá nhiều lỗi loại này trong 10 phút, phần còn lại chỉ nằm trong log máy chủ",
    });
    return true;
  }

  const extraBefore = seen ? seen.extra : 0;
  if (repeats.size >= MAX_KEYS) {
    const oldestKey = repeats.keys().next().value;
    if (oldestKey !== undefined) {
      repeats.delete(oldestKey);
    }
  }
  repeats.delete(key);
  repeats.set(key, { at: nowMs, extra: 0 });

  const finalDetail = {
    ...detail,
    ...(extraBefore > 0 ? { lap_lai: extraBefore } : {}),
  };

  recordError({
    kind,
    playerId,
    source,
    message,
    detail: finalDetail,
  });

  return true;
}

const installedTargets = new WeakSet();

export function installConsoleJournal(target = console) {
  if (installedTargets.has(target)) return;
  installedTargets.add(target);

  const origError = target.error?.bind(target);
  const origWarn = target.warn?.bind(target);

  if (origError) {
    target.error = (...args) => {
      origError(...args);
      try {
        noteConsoleLine("error", args);
      } catch {}
    };
  }

  if (origWarn) {
    target.warn = (...args) => {
      origWarn(...args);
      try {
        noteConsoleLine("warn", args);
      } catch {}
    };
  }
}
