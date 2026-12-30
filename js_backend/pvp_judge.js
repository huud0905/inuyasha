import { Worker } from "node:worker_threads";

const WORKER_URL = new URL("./xxbz_shadow_worker.cjs", import.meta.url);
const IDLE_TIMEOUT_MS = 120_000;
const MAX_JOBS_PER_WORKER = 200;
const MAX_QUEUE = 40;
const CALL_TIMEOUT_MS = 25_000;
const MAX_ENTRIES = 500;
const ENTRY_TTL_MS = 15 * 60 * 1000;
const VALID_MODES = new Set(["pvp", "gddh", "pvp_inter", "story", "bdd", "elite", "wboss", "gboss", "yv", "fairpvp", "uncharted", "goddomain"]);
// Ba kiểu máy tính trận: "web" (trình duyệt), "std" (bộ Lua dự phòng của bản web), "native" (exe/apk).
// Dãy số ngẫu nhiên mỗi kiểu một khác nên trận sát nút phải chấm bằng đúng kiểu máy của người chơi.
const ENGINE_KINDS = ["web", "std", "native"];

const jobs = new Map();
const queue = [];

let worker = null;
let workerJobs = 0;
let idleTimer = null;
let inFlight = null;
let nextJobId = 1;

function isDisabled() {
  return process.env.INU_PVP_JUDGE === "0";
}

function makeKey(playerId, mode) {
  const pid = String(playerId ?? "").trim();
  if (!pid || !VALID_MODES.has(mode)) return "";
  return `${pid}|${mode}`;
}

function clearIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function terminateWorker() {
  clearIdleTimer();
  const w = worker;
  worker = null;
  workerJobs = 0;
  if (w) {
    try {
      w.terminate();
    } catch {}
  }
}

function scheduleIdleTimer() {
  clearIdleTimer();
  if (!worker || inFlight || queue.length > 0) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (!inFlight && queue.length === 0) {
      terminateWorker();
    }
  }, IDLE_TIMEOUT_MS);
  if (typeof idleTimer.unref === "function") idleTimer.unref();
}

function handleWorkerFailure(w) {
  if (w !== worker) return;
  const cur = inFlight;
  inFlight = null;
  if (cur) clearTimeout(cur.timer);
  terminateWorker();
  if (cur) cur.resolve(null);
  pumpQueue();
}

function onWorkerMessage(w, msg) {
  if (w !== worker || !inFlight || !msg || msg.id !== inFlight.id) return;
  const cur = inFlight;
  inFlight = null;
  clearTimeout(cur.timer);
  workerJobs += 1;
  if (cur.onRaw) { try { cur.onRaw(msg); } catch {} }
  const win = msg.ok === true && (msg.win === 0 || msg.win === 1) ? msg.win : null;
  if (workerJobs >= MAX_JOBS_PER_WORKER) {
    terminateWorker();
  }
  cur.resolve(win);
  pumpQueue();
}

function ensureWorker() {
  if (worker) return worker;
  const w = new Worker(WORKER_URL, {
    resourceLimits: { maxOldGenerationSizeMb: 128 },
  });
  w.unref();
  w.on("message", (msg) => onWorkerMessage(w, msg));
  w.on("error", () => handleWorkerFailure(w));
  w.on("exit", () => handleWorkerFailure(w));
  worker = w;
  workerJobs = 0;
  return w;
}

function dropStaleQueued() {
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].isStale && queue[i].isStale()) {
      const [removed] = queue.splice(i, 1);
      removed.resolve(null);
    }
  }
}

function pumpQueue() {
  while (!inFlight && queue.length > 0) {
    const task = queue.shift();
    if (task.isStale && task.isStale()) {
      task.resolve(null);
      continue;
    }
    const id = nextJobId++;
    let w;
    try {
      w = ensureWorker();
    } catch {
      terminateWorker();
      task.resolve(null);
      continue;
    }
    clearIdleTimer();
    const timer = setTimeout(() => {
      if (!inFlight || inFlight.id !== id) return;
      const cur = inFlight;
      inFlight = null;
      terminateWorker();
      cur.resolve(null);
      pumpQueue();
    }, CALL_TIMEOUT_MS);
    if (typeof timer.unref === "function") timer.unref();
    inFlight = { id, resolve: task.resolve, timer, onRaw: task.onRaw || null };
    try {
      w.postMessage({
        id,
        kind: task.kind || "pvp",
        variant: task.variant,
        fightInfo: task.fightInfo,
        data: task.data || "",
      });
    } catch {
      clearTimeout(timer);
      inFlight = null;
      terminateWorker();
      task.resolve(null);
      continue;
    }
    return;
  }
  if (!inFlight && queue.length === 0 && worker) {
    scheduleIdleTimer();
  }
}

function enqueueJob(fightInfo, variant, isStale, kind = "pvp", data = "", onRaw = null) {
  if (queue.length >= MAX_QUEUE) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    queue.push({ fightInfo, variant, isStale, kind, data, resolve, onRaw });
    pumpQueue();
  });
}

function pruneExpired(now) {
  for (const [k, entry] of jobs) {
    if (now - entry.createdAt > ENTRY_TTL_MS) {
      entry.replaced = true;
      jobs.delete(k);
    }
  }
}

function getValidEntry(playerId, mode) {
  const key = makeKey(playerId, mode);
  if (!key) return null;
  const entry = jobs.get(key);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > ENTRY_TTL_MS) {
    entry.replaced = true;
    jobs.delete(key);
    return null;
  }
  return entry;
}

function awaitWithTimeout(promise, ms) {
  if (!promise || ms <= 0) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const t = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(false);
    }, ms);
    if (typeof t.unref === "function") t.unref();
    Promise.resolve(promise).then(
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(t);
        resolve(true);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(t);
        resolve(true);
      }
    );
  });
}

export function start(playerId, mode, fightInfo, predictedWin) {
  try {
    if (isDisabled()) return;
    const key = makeKey(playerId, mode);
    if (!key || !fightInfo || typeof fightInfo !== "object" || !fightInfo.FightObjs) return;

    const now = Date.now();
    const prev = jobs.get(key);
    if (prev) {
      prev.replaced = true;
      jobs.delete(key);
      dropStaleQueued();
    }
    pruneExpired(now);
    while (jobs.size >= MAX_ENTRIES) {
      const oldestKey = jobs.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = jobs.get(oldestKey);
      if (oldest) oldest.replaced = true;
      jobs.delete(oldestKey);
    }

    const snapshot = JSON.parse(JSON.stringify({ FightObjs: fightInfo.FightObjs }));
    const predicted =
      predictedWin === 1 || predictedWin === true
        ? 1
        : predictedWin === 0 || predictedWin === false
          ? 0
          : null;

    const entry = {
      playerId: String(playerId).trim(),
      mode,
      fightInfo: snapshot,
      predicted,
      verdict: null,
      done: false,
      auto: {},
      autoResult: {},
      aliveBy: {},
      replays: {},
      clientHp: null,
      replaced: false,
      createdAt: now,
      promise: null,
    };
    jobs.set(key, entry);

    entry.promise = enqueueJob(
      snapshot,
      "web",
      () => entry.replaced,
      "pvp",
      "",
      (msg) => {
        if (msg && msg.ok === true && Number.isInteger(msg.alive)) {
          entry.aliveBy.web = { win: msg.win, alive: msg.alive };
        }
      }
    ).then((res) => {
      if (!entry.replaced && (res === 0 || res === 1)) {
        entry.verdict = res;
      }
      entry.done = true;
      return entry.verdict;
    });
    entry.promise.catch(() => {});
  } catch {
    // Synchronous RPC callers must never throw
  }
}

async function matchOtherEngine(entry, claim, deadline) {
  for (const kind of ENGINE_KINDS) {
    if (kind === "web") continue;
    if (entry.replaced) return false;
    if (!entry.auto[kind]) {
      entry.auto[kind] = enqueueJob(
        entry.fightInfo,
        kind,
        () => entry.replaced,
        "pvp",
        "",
        (msg) => {
          if (msg && msg.ok === true && Number.isInteger(msg.alive)) {
            entry.aliveBy[kind] = { win: msg.win, alive: msg.alive };
          }
        }
      ).then(
        (res) => {
          entry.autoResult[kind] = res === 0 || res === 1 ? res : null;
        },
        () => {
          entry.autoResult[kind] = null;
        }
      );
    }
    await awaitWithTimeout(entry.auto[kind], deadline - Date.now());
    if (entry.replaced) return false;
    if (entry.autoResult[kind] === claim) {
      entry.verdict = claim;
      return true;
    }
  }
  return false;
}

function clientReport(dataStr) {
  let kind = null;
  let hp = null;
  if (typeof dataStr !== "string" || !dataStr) return { kind, hp };
  try {
    const m = dataStr.slice(-200).match(/"vm"\s*:\s*"(web|std|native)"/);
    if (m) kind = m[1];
  } catch {}
  try {
    const parsed = JSON.parse(dataStr);
    const arr = parsed && Array.isArray(parsed.hp) ? parsed.hp[0] : null;
    if (Array.isArray(arr)) {
      const map = new Map();
      for (const item of arr) {
        if (!item || typeof item !== "object") continue;
        const pos = Number(item.PosId);
        const val = item.HP === null || item.HP === "" ? NaN : Number(item.HP);
        if (Number.isInteger(pos) && pos >= 1 && pos <= 12 && Number.isFinite(val)) {
          map.set(pos, val);
        }
      }
      if (map.size > 0) hp = map;
    }
  } catch {}
  return { kind, hp };
}

// số tướng còn sống của người chơi theo lượt chấm đã chốt kết quả.
export function alive(playerId, mode) {
  try {
    if (isDisabled()) return null;
    const entry = getValidEntry(playerId, mode);
    if (!entry || (entry.verdict !== 0 && entry.verdict !== 1)) return null;
    for (const kind of ENGINE_KINDS) {
      const info = entry.aliveBy[kind];
      if (info && info.win === entry.verdict) {
        return info.alive;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function verdict(playerId, mode) {
  try {
    if (isDisabled()) return null;
    const entry = getValidEntry(playerId, mode);
    if (!entry) return null;
    return entry.verdict === 0 || entry.verdict === 1 ? entry.verdict : null;
  } catch {
    return null;
  }
}

export async function wait(playerId, mode, clientClaim, timeoutMs) {
  try {
    if (isDisabled()) return null;
    const entry = getValidEntry(playerId, mode);
    if (!entry) return null;

    const totalMs = Number.isFinite(Number(timeoutMs)) ? Math.max(0, Number(timeoutMs)) : 15000;
    const deadline = Date.now() + totalMs;

    if (!entry.done && entry.promise) {
      await awaitWithTimeout(entry.promise, deadline - Date.now());
    }
    if (entry.replaced) return null;

    const hasClaim = clientClaim === 0 || clientClaim === 1;
    if (hasClaim && (entry.verdict === 0 || entry.verdict === 1) && entry.verdict !== clientClaim) {
      await matchOtherEngine(entry, clientClaim, deadline);
    }
    if (entry.replaced) return null;

    const finalVerdict = entry.verdict === 0 || entry.verdict === 1 ? entry.verdict : null;
    if (hasClaim && finalVerdict !== null && finalVerdict !== clientClaim) {
      console.warn(
        "[PvpJudge] mismatch " +
          JSON.stringify({
            playerId: entry.playerId,
            mode: entry.mode,
            claim: clientClaim,
            verdict: finalVerdict,
            predicted: entry.predicted,
          })
      );
    }
    return finalVerdict;
  } catch {
    return null;
  }
}

export async function replayVerdict(playerId, mode, dataStr, timeoutMs) {
  try {
    if (isDisabled()) return null;
    const entry = getValidEntry(playerId, mode);
    if (!entry) return null;
    if (entry.replaced) return null;
    if (typeof dataStr !== "string" || dataStr === "") return null;

    const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 10000);
    const { kind, hp } = clientReport(dataStr);
    entry.clientHp = hp;
    entry.clientKind = kind;
    const order = kind ? [kind, ...ENGINE_KINDS.filter((k) => k !== kind)] : ENGINE_KINDS;
    for (const k of order) {
      if (!entry.replays[k]) {
        const info = { win: null, rounds: 0, sameHp: null };
        entry.replays[k] = {
          info,
          promise: enqueueJob(entry.fightInfo, k, () => entry.replaced, "replay", dataStr, (msg) => {
            if (!msg || msg.ok !== true) return;
            info.rounds = Number(msg.rounds) || 0;
            if (entry.clientHp && Array.isArray(msg.hp) && msg.hp.length > 0) {
              info.sameHp = msg.hp.every(
                ([pos, v]) =>
                  entry.clientHp.has(pos) &&
                  Math.abs(entry.clientHp.get(pos) - v) <= 1 + Math.abs(v) * 1e-9
              );
            }
          }).then(
            (res) => {
              info.win = res === 0 || res === 1 ? res : null;
            },
            () => {}
          ),
        };
      }
      const { info } = entry.replays[k];
      await awaitWithTimeout(entry.replays[k].promise, deadline - Date.now());
      if (entry.replaced) return null;
      if (info.win === 1) {
        entry.verdict = 1;
        console.log(
          "[PvpJudge] replay accepted " +
            JSON.stringify({ playerId: entry.playerId, mode: entry.mode, engine: k })
        );
        return 1;
      }
    }
    if (order.some((k) => entry.replays[k]?.info.win === 0)) {
      console.warn(
        "[PvpJudge] replay rejected " +
          JSON.stringify({ playerId: entry.playerId, mode: entry.mode, detail: explain(playerId, mode) })
      );
      return 0;
    }
    return null;
  } catch {
    return null;
  }
}

// Ghi nhận thông tin sát thương trận boss
export function startDamage(playerId, mode, fightInfo) {
  try {
    if (isDisabled()) return;
    const key = makeKey(playerId, mode);
    if (!key || !fightInfo || typeof fightInfo !== "object" || !fightInfo.FightObjs) return;

    const now = Date.now();
    const prev = jobs.get(key);
    if (prev) {
      prev.replaced = true;
      jobs.delete(key);
      dropStaleQueued();
    }
    pruneExpired(now);
    while (jobs.size >= MAX_ENTRIES) {
      const oldestKey = jobs.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = jobs.get(oldestKey);
      if (oldest) oldest.replaced = true;
      jobs.delete(oldestKey);
    }

    const snapshot = JSON.parse(JSON.stringify({ FightObjs: fightInfo.FightObjs }));
    const entry = {
      playerId: String(playerId).trim(),
      mode,
      fightInfo: snapshot,
      replays: {},
      auto: {},
      autoResult: {},
      aliveBy: {},
      verdict: null,
      done: true,
      promise: null,
      predicted: null,
      clientHp: null,
      replaced: false,
      createdAt: now,
      dmg: null,
    };
    jobs.set(key, entry);
  } catch {
    // Không bao giờ ném lỗi
  }
}

// Chấm điểm sát thương boss do client báo lên
export async function judgeDamage(playerId, mode, claim, dataStr, timeoutMs = 15000) {
  try {
    if (isDisabled()) return null;
    const entry = getValidEntry(playerId, mode);
    if (!entry) return null;

    const claimNum = Math.max(0, Number(claim) || 0);
    const rep = clientReport(dataStr);
    const clientKind = rep && rep.kind;
    const order = [clientKind, ...ENGINE_KINDS.filter((k) => k !== clientKind)].filter((k) => ENGINE_KINDS.includes(k));

    const startT = Date.now();
    let best = null;
    let answered = false;

    for (const k of order) {
      const remaining = timeoutMs - (Date.now() - startT);
      if (remaining <= 0) break;

      let engineMax = null;
      const onRaw = (msg) => {
        if (msg && msg.ok) {
          const hpDmg = Number(msg.hpDamage) || 0;
          const statDmg = Number(msg.statDamage) || 0;
          const srvDmg = Number(msg.serverDamage) || 0;
          const val = Math.max(hpDmg, statDmg, srvDmg);
          if (engineMax === null || val > engineMax) {
            engineMax = val;
          }
        }
      };

      const jobPromise = enqueueJob(
        entry.fightInfo,
        k,
        () => entry.replaced,
        "replay",
        typeof dataStr === "string" ? dataStr : "",
        onRaw
      );
      await awaitWithTimeout(jobPromise, remaining);

      if (engineMax !== null) {
        answered = true;
        if (best === null || engineMax > best) {
          best = engineMax;
        }
        if (claimNum <= best * 1.02 + 1) {
          entry.dmg = {
            value: Math.trunc(Math.min(claimNum, best * 1.02 + 1)),
            ok: true,
          };
          return entry.dmg;
        }
      }
    }

    if (answered && best !== null) {
      entry.dmg = {
        value: Math.trunc(best),
        ok: false,
      };
      console.warn(
        "[PvpJudge] damage capped " +
          JSON.stringify({ playerId, mode, claim, best })
      );
    }

    return entry.dmg;
  } catch {
    return null;
  }
}

// Lấy kết quả sát thương trận boss
export function damage(playerId, mode) {
  try {
    if (isDisabled()) return null;
    const entry = getValidEntry(playerId, mode);
    return entry ? entry.dmg : null;
  } catch {
    return null;
  }
}

export function certainLoss(playerId, mode) {
  try {
    if (isDisabled()) return false;
    const entry = getValidEntry(playerId, mode);
    if (!entry) return false;
    const rep = entry.clientKind ? entry.replays?.[entry.clientKind] : null;
    // Phát lại đúng trận của người chơi (cùng kiểu máy, khớp máu cuối trận) mà vẫn thua thì chắc chắn là thua.
    return Boolean(rep && rep.info.win === 0 && rep.info.sameHp === true);
  } catch {
    return false;
  }
}

export function explain(playerId, mode) {
  try {
    if (isDisabled()) return null;
    const entry = getValidEntry(playerId, mode);
    if (!entry) return null;
    const NAMES = { web: "web", std: "web dự phòng", native: "exe/apk" };
    const parts = [];
    if (entry.clientKind && NAMES[entry.clientKind]) {
      parts.push(`máy người chơi: ${NAMES[entry.clientKind]}`);
    }
    const matched = [];
    let hasHpCheck = false;
    for (const kind of ENGINE_KINDS) {
      const rep = entry.replays && entry.replays[kind];
      if (!rep) continue;
      const { info } = rep;
      if (info.win === 0 || info.win === 1) {
        parts.push(`${NAMES[kind]}: ${info.win === 1 ? "thắng" : "thua"} hiệp ${info.rounds}`);
      }
      if (info.sameHp !== null && info.sameHp !== undefined) {
        hasHpCheck = true;
        if (info.sameHp === true) matched.push(NAMES[kind]);
      }
    }
    if (hasHpCheck) {
      parts.push(
        matched.length > 0
          ? `máu cuối trận khớp ${matched.join(", ")}`
          : "máu cuối trận không khớp kiểu máy nào"
      );
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  } catch {
    return null;
  }
}

async function judgePveClaim(pid, mode, rawClaim, rawData) {
  // Ải chương: chỉ cần phán quyết khi client báo thắng (judge chỉ dùng để chấp nhận thắng)
  const raw = rawClaim !== null && typeof rawClaim === "object" ? rawClaim.value : rawClaim;
  const claim = raw === 1 || raw === true || raw === "1" || raw === "true" ? 1 : 0;
  if (claim === 1) {
    const data = typeof rawData === "string" ? rawData : "";
    const v = await wait(pid, mode, null, 8000);
    // Chấm lại đúng các thao tác người chơi đã gửi, trên cả ba kiểu máy; không có thao tác thì cho máy tự đánh lại.
    if (v !== 1) {
      if (data) await replayVerdict(pid, mode, data, 12000);
      else await wait(pid, mode, claim, 8000);
    }
  }
}

export async function beforeRpc(rpcKey, playerId, args) {
  try {
    if (isDisabled()) return;
    const pid = String(playerId ?? "").trim();
    if (!pid) return;
    const key = String(rpcKey || "").toLowerCase();
    const a = Array.isArray(args) ? args : [];

    switch (key) {
      case "pvp.pvpfightsync":
        await wait(pid, "pvp", a[2] == 1 ? 1 : 0, 15000);
        return;
      case "gddh.fightsync":
        await wait(pid, "gddh", a[1] == 1 ? 1 : 0, 15000);
        return;
      case "pvpinter.fightsync":
      case "pvpinter.pvpintersync":
        await wait(pid, "pvp_inter", a[1] == 1 ? 1 : 0, 15000);
        return;
      case "pvp.pvpfight":
        await wait(pid, "pvp", null, 8000);
        return;
      case "gddh.rankwrestlerace":
        await wait(pid, "gddh", null, 8000);
        return;
      case "pvpinter.getpvpinterinfo":
        await wait(pid, "pvp_inter", null, 3000);
        return;
      case "pvpinter.fightformatch":
      case "pvpinter.fightforuping":
        await wait(pid, "pvp_inter", null, 8000);
        return;
      case "fairpvp.getfightinfo":
        await wait(pid, "fairpvp", null, 15000);
        return;
      case "fairpvp.match":
      case "fairpvp.drawchallengereward":
        await wait(pid, "fairpvp", null, 8000);
        return;
      case "fairpvp.getfairpvpdata":
        await wait(pid, "fairpvp", null, 3000);
        return;
      case "goddomain.fight":
        await wait(pid, "goddomain", null, 15000);
        return;
      case "uncharted.getfightinfo":
        await wait(pid, "uncharted", null, 15000);
        return;
      case "uncharted.match":
      case "uncharted.territory":
      case "uncharted.reward":
      case "uncharted.copy":
      case "uncharted.formation":
        await wait(pid, "uncharted", null, 8000);
        return;
      case "uncharted.getinfo":
        await wait(pid, "uncharted", null, 3000);
        return;
      case "battle.fight":
        await judgePveClaim(pid, "story", a[3], a[4]);
        return;
      case "bddinfo.fight":
        await judgePveClaim(pid, "bdd", a[2], a[3]);
        return;
      case "elitebattle.fight":
        await judgePveClaim(pid, "elite", a[1], a[2]);
        return;
      case "worldboss.fight":
        await judgeDamage(pid, "wboss", a[2], a[1], 15000);
        return;
      case "guildbossinfo.fight":
        await judgeDamage(pid, "gboss", a[2], a[1], 15000);
        return;
      case "bossbattle.fight": {
        // Báo thắng thì phải hạ hết máu boss, bộ chấm tự kiểm tra có đúng không
        const won = a[2] === true || a[2] === 1 || ["1", "true"].includes(String(a[2]).toLowerCase());
        const foeHp = Number(getValidEntry(pid, "yv")?.fightInfo?.FightObjs?.[0]?.Heros?.[7]?.HP) || 0;
        await judgeDamage(pid, "yv", won ? Math.max(Number(a[4]) || 0, foeHp) : a[4], a[3], 15000);
        return;
      }
      default:
        return;
    }
  } catch {
    // Never throw
  }
}

export function install() {
  globalThis.__INU_PVP_JUDGE__ = { start, verdict, alive, replayVerdict, explain, certainLoss, startDamage, damage };
}
