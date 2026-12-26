// Thống kê người chơi cho trang quản trị (chỉ đọc)
import * as mp from "./multiplayer_store.js";

// Cache theo số ngày, TTL 10 phút, fresh giới hạn 60s
const cacheMap = new Map();

// Trả về số ngày VN (UTC+7) từ unix timestamp (giây)
function dayIdx(sec) {
  return Math.floor((Number(sec) + 25200) / 86400);
}

// Chuyển YYYYMMDD (ví dụ 20261221) thành số ngày VN
function fromYmd(ymdInt) {
  const num = Number(ymdInt);
  const y = Math.floor(num / 10000);
  const m = Math.floor((num % 10000) / 100);
  const d = num % 100;
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

// Chuyển số ngày VN thành chuỗi YYYY-MM-DD
function ymd(idx) {
  if (idx === null || idx === undefined || isNaN(idx)) return "";
  const d = new Date(Number(idx) * 86400000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${da}`;
}

// Chuyển số ngày VN thành số nguyên YYYYMMDD
function toYmdInt(idx) {
  const d = new Date(Number(idx) * 86400000);
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}

// Kiểm tra loại bỏ người chơi bot, guest, qa hoặc ID rỗng
function skip(pid) {
  if (!pid || String(pid).trim() === "") return true;
  return Boolean(
    mp.isBotPlayerId?.(pid) ||
      mp.isHostedGuestPlayerId?.(pid) ||
      mp.isQaPlayerId?.(pid)
  );
}

// Thực thi SQL qua Turso hoặc getConn local
async function q(sql, params = [], { turso, getConn } = {}) {
  if (turso) {
    try {
      const res = await turso.executeBatch([{ sql, params }], { transactional: false });
      return res?.[0]?.rows ?? [];
    } catch (err) {
      if (String(err?.message || err).toLowerCase().includes("no such table")) return [];
      throw err;
    }
  }
  if (!getConn) return [];
  let conn;
  try {
    conn = await getConn();
    const res = conn.execute(sql, params);
    return res?.fetchall?.() ?? [];
  } catch (err) {
    if (String(err?.message || err).toLowerCase().includes("no such table")) return [];
    throw err;
  } finally {
    try {
      conn?.close?.();
    } catch {}
  }
}

// Nhãn nhóm cấp độ (mỗi nhóm 10 cấp)
function getCapLabel(lv) {
  const l = Math.max(1, Number(lv) || 1);
  if (l >= 120) return "120+";
  const start = Math.floor(l / 10) * 10;
  if (start === 0) return "1-9";
  return `${start}-${start + 9}`;
}

export async function playerStats({
  turso,
  getConn,
  days = 30,
  nowMs = Date.now(),
  fresh = false,
} = {}) {
  try {
    const clampedDays = Math.max(7, Math.min(90, Math.round(Number(days) || 30)));
    const cacheKey = String(clampedDays);
    const cached = cacheMap.get(cacheKey);

    if (cached) {
      const age = nowMs - cached.ts;
      if (age < 600000) {
        if (!fresh || nowMs - cached.freshTs < 60000) {
          return cached.data;
        }
      }
    }

    const nowSec = Math.floor(nowMs / 1000);
    const today = dayIdx(nowSec);
    const log120StartInt = toYmdInt(today - 120);

    // 1. Lấy dữ liệu tiến độ người chơi
    const progressRows = await q(
      "SELECT player_id, day, lv, vip FROM player_progress_daily WHERE day >= ? ORDER BY day ASC LIMIT 200000",
      [log120StartInt],
      { turso, getConn }
    );

    // Parse progress và xác định logStart
    let logStart = null;
    const dayActiveMap = new Map();
    const firstSeenMap = new Map();

    for (const row of progressRows) {
      const pid = String(row.player_id ?? row[0] ?? "").trim();
      if (skip(pid)) continue;
      const dayYmd = Number(row.day ?? row[1]);
      if (!dayYmd) continue;
      const d = fromYmd(dayYmd);

      if (logStart === null || d < logStart) {
        logStart = d;
      }

      let set = dayActiveMap.get(d);
      if (!set) {
        set = new Set();
        dayActiveMap.set(d, set);
      }
      set.add(pid);

      if (!firstSeenMap.has(pid)) {
        firstSeenMap.set(pid, d);
      }
    }

    // Kết quả rỗng nếu không có dữ liệu progress
    if (logStart === null) {
      const emptyResult = {
        ok: true,
        tuNgay: "",
        homNay: ymd(today),
        days: [],
        cohorts: [],
        giuChan: {
          "1": { co: 0, con: 0 },
          "3": { co: 0, con: 0 },
          "7": { co: 0, con: 0 },
          "14": { co: 0, con: 0 },
          "30": { co: 0, con: 0 },
        },
        capNghi: [],
        gio: new Array(24).fill(0),
        tong: {
          nhanVat: 0,
          vao7: 0,
          vao30: 0,
          moi7: 0,
          nap30: 0,
          vnd30: 0,
          napTuTruoc: 0,
        },
        luc: nowSec,
      };
      cacheMap.set(cacheKey, {
        data: emptyResult,
        ts: nowMs,
        freshTs: fresh ? nowMs : (cached?.freshTs || 0),
      });
      return emptyResult;
    }

    // 2. Lấy dữ liệu phiên chơi
    const logStartSec = logStart * 86400 - 25200;
    const sessionRows = await q(
      "SELECT CAST((ts + 25200) / 86400 AS INTEGER) AS d, COUNT(*) AS n, SUM(COALESCE(json_extract(detail, '$.thoi_luong_phut'), 0)) AS phut FROM access_log WHERE kind = 'session_end' AND ts >= ? GROUP BY d",
      [logStartSec],
      { turso, getConn }
    );
    const sessionsByDay = new Map();
    for (const sRow of sessionRows) {
      const d = Number(sRow.d ?? sRow[0]);
      const n = Math.round(Number(sRow.n ?? sRow[1]) || 0);
      const phut = Math.round(Number(sRow.phut ?? sRow[2]) || 0);
      sessionsByDay.set(d, { phien: n, phut });
    }

    // 3. Lấy dữ liệu đăng nhập theo giờ trong 14 ngày qua
    const hourRows = await q(
      "SELECT CAST(((ts + 25200) / 3600) % 24 AS INTEGER) AS h, COUNT(*) AS n FROM access_log WHERE kind IN ('game_login','session_start') AND player_id != '' AND ts >= ? GROUP BY h",
      [nowSec - 14 * 86400],
      { turso, getConn }
    );
    const gio = new Array(24).fill(0);
    for (const hRow of hourRows) {
      const h = Number(hRow.h ?? hRow[0]);
      const n = Math.round(Number(hRow.n ?? hRow[1]) || 0);
      if (!isNaN(h) && h >= 0 && h < 24) {
        gio[h] = n;
      }
    }

    // 4. Lấy danh sách nhân vật từ CSDL local
    let playerRows = [];
    if (getConn) {
      let conn;
      try {
        conn = await getConn();
        const res = conn.execute(
          "SELECT player_id, lv, vip, last_login_time FROM players WHERE player_name IS NOT NULL AND TRIM(player_name) != ''"
        );
        playerRows = res?.fetchall?.() ?? [];
      } catch (err) {
        if (!String(err?.message || err).toLowerCase().includes("no such table")) {
          throw err;
        }
      } finally {
        try {
          conn?.close?.();
        } catch {}
      }
    }

    // 5. Lấy đơn nạp từ shared state trên local connection
    let rawOrders = [];
    if (getConn) {
      let conn;
      try {
        conn = await getConn();
        const state = mp.loadSharedState(
          conn,
          mp.GLOBAL_SCOPE,
          "admin_charge_orders",
          () => ({ orders: [] })
        );
        rawOrders = Array.isArray(state?.orders) ? state.orders : [];
      } catch (err) {
        rawOrders = [];
      } finally {
        try {
          conn?.close?.();
        } catch {}
      }
    }

    const keptOrders = [];
    for (const ord of rawOrders) {
      if (!ord) continue;
      if (Number(ord.Status) !== 1) continue;
      if (ord.RevokedAt) continue;
      const pid = String(ord.PlayerId || "").trim();
      if (skip(pid)) continue;

      // Quà admin cấp (PaidVnd === 0) -> bỏ qua
      if (
        ord.PaidVnd !== undefined &&
        ord.PaidVnd !== null &&
        Number(ord.PaidVnd) === 0
      ) {
        continue;
      }

      const paid = Number(ord.PaidVnd) || Number(ord.AmountVnd) || 0;
      if (paid <= 0) continue;

      const rawTs = Number(ord.ConfirmedAt) || Number(ord.CreatedAt) || 0;
      if (!rawTs) continue;
      const tsSec = rawTs > 2e9 ? Math.floor(rawTs / 1000) : rawTs;
      const ordDay = dayIdx(tsSec);

      keptOrders.push({ pid, paid, day: ordDay });
    }

    // Gom đơn nạp theo ngày
    const ordersByDay = new Map();
    for (const ord of keptOrders) {
      let item = ordersByDay.get(ord.day);
      if (!item) {
        item = { payers: new Set(), totalVnd: 0 };
        ordersByDay.set(ord.day, item);
      }
      item.payers.add(ord.pid);
      item.totalVnd += ord.paid;
    }

    // Xử lý logic người chơi mới / quay lại
    let runMax = 0;
    const logStartActive = dayActiveMap.get(logStart);
    if (logStartActive) {
      for (const pid of logStartActive) {
        const num = Number(pid);
        if (!isNaN(num) && num > runMax) runMax = num;
      }
    }
    for (const pRow of playerRows) {
      const pid = String(pRow.player_id ?? pRow[0] ?? "").trim();
      if (skip(pid)) continue;
      const lastTs = Number(pRow.last_login_time ?? pRow[3] ?? 0);
      if (!lastTs) continue;
      const sec = lastTs > 2e9 ? Math.floor(lastTs / 1000) : lastTs;
      if (dayIdx(sec) < logStart) {
        const num = Number(pid);
        if (!isNaN(num) && num > runMax) runMax = num;
      }
    }

    const allDays = Array.from(dayActiveMap.keys()).sort((a, b) => a - b);
    const maxDay = allDays.length > 0 ? allDays[allDays.length - 1] : logStart;

    const newPlayersMap = new Map();
    const returnedPlayersMap = new Map();
    const lastActiveDayMap = new Map();

    for (let d = logStart; d <= maxDay; d++) {
      const activeSet = dayActiveMap.get(d);
      if (!activeSet) continue;

      const runMaxBefore = runMax;
      let dayMaxId = runMax;

      const newSet = new Set();
      const retSet = new Set();

      for (const pid of activeSet) {
        const numId = Number(pid);
        if (!isNaN(numId) && numId > dayMaxId) {
          dayMaxId = numId;
        }

        const fs = firstSeenMap.get(pid);
        if (fs === d) {
          if (d > logStart && !isNaN(numId) && numId > runMaxBefore) {
            newSet.add(pid);
          } else if (d > logStart) {
            retSet.add(pid);
          }
        } else {
          const prevDay = lastActiveDayMap.get(pid);
          if (prevDay !== undefined && d - prevDay >= 4) {
            retSet.add(pid);
          }
        }

        lastActiveDayMap.set(pid, d);
      }

      if (newSet.size > 0) newPlayersMap.set(d, newSet);
      if (retSet.size > 0) returnedPlayersMap.set(d, retSet);

      runMax = dayMaxId;
    }

    // Giữ chân (tỷ lệ giữ chân từ logStart)
    const kList = [1, 3, 7, 14, 30];
    const giuChan = {
      "1": { co: 0, con: 0 },
      "3": { co: 0, con: 0 },
      "7": { co: 0, con: 0 },
      "14": { co: 0, con: 0 },
      "30": { co: 0, con: 0 },
    };

    for (let c = logStart; c <= today; c++) {
      const newSet = newPlayersMap.get(c);
      if (!newSet || newSet.size === 0) continue;
      const cSize = newSet.size;

      for (const k of kList) {
        if (c + k < today) {
          giuChan[String(k)].co += cSize;
          const targetActive = dayActiveMap.get(c + k);
          if (targetActive) {
            let kept = 0;
            for (const pid of newSet) {
              if (targetActive.has(pid)) kept++;
            }
            giuChan[String(k)].con += kept;
          }
        }
      }
    }

    // Danh sách ngày và cohorts trong cửa sổ `days`
    const startDay = Math.max(logStart, today - clampedDays + 1);
    const daysList = [];
    const cohorts = [];

    for (let d = startDay; d <= today; d++) {
      const activeSet = dayActiveMap.get(d);
      const activeCount = activeSet ? activeSet.size : 0;
      const moiCount = newPlayersMap.get(d)?.size || 0;
      const quayLaiCount = returnedPlayersMap.get(d)?.size || 0;

      const ordInfo = ordersByDay.get(d);
      const nguoiNap = ordInfo ? ordInfo.payers.size : 0;
      const vnd = ordInfo ? ordInfo.totalVnd : 0;

      const sessInfo = sessionsByDay.get(d);
      const phut = sessInfo ? sessInfo.phut : 0;
      const phien = sessInfo ? sessInfo.phien : 0;

      daysList.push({
        day: ymd(d),
        active: activeCount,
        moi: moiCount,
        quayLai: quayLaiCount,
        nguoiNap,
        vnd,
        phut,
        phien,
      });

      // Cohorts cho các ngày có người chơi mới
      const newSet = newPlayersMap.get(d);
      if (newSet && newSet.size > 0) {
        const cEntry = {
          day: ymd(d),
          size: newSet.size,
          k1: null,
          k3: null,
          k7: null,
          k14: null,
          k30: null,
        };
        for (const k of kList) {
          if (d + k < today) {
            const targetActive = dayActiveMap.get(d + k);
            let kept = 0;
            if (targetActive) {
              for (const pid of newSet) {
                if (targetActive.has(pid)) kept++;
              }
            }
            cEntry[`k${k}`] = kept;
          }
        }
        cohorts.push(cEntry);
      }
    }

    // Phân bố cấp độ / nghỉ game (capNghi)
    const BUCKET_LABELS = [
      "1-9",
      "10-19",
      "20-29",
      "30-39",
      "40-49",
      "50-59",
      "60-69",
      "70-79",
      "80-89",
      "90-99",
      "100-109",
      "110-119",
      "120+",
    ];
    const bucketMap = new Map();
    for (const label of BUCKET_LABELS) {
      bucketMap.set(label, { cap: label, conChoi: 0, nghi: 0 });
    }

    let nhanVatCount = 0;
    for (const pRow of playerRows) {
      const pid = String(pRow.player_id ?? pRow[0] ?? "").trim();
      if (skip(pid)) continue;
      nhanVatCount++;

      const lv = Math.max(1, Math.round(Number(pRow.lv ?? pRow[1]) || 1));
      const lastTs = Number(pRow.last_login_time ?? pRow[3] ?? 0);
      const sec = lastTs > 2e9 ? Math.floor(lastTs / 1000) : lastTs;
      const isConChoi = sec > 0 && dayIdx(sec) >= today - 6;

      const label = getCapLabel(lv);
      const b = bucketMap.get(label);
      if (b) {
        if (isConChoi) b.conChoi++;
        else b.nghi++;
      }
    }

    const capNghi = BUCKET_LABELS.map((lbl) => bucketMap.get(lbl)).filter(
      (b) => b && (b.conChoi > 0 || b.nghi > 0)
    );

    // Thống kê tổng quan (tong)
    const setVao7 = new Set();
    for (let d = today - 6; d <= today; d++) {
      const set = dayActiveMap.get(d);
      if (set) {
        for (const pid of set) setVao7.add(pid);
      }
    }

    const setVao30 = new Set();
    for (let d = today - 29; d <= today; d++) {
      const set = dayActiveMap.get(d);
      if (set) {
        for (const pid of set) setVao30.add(pid);
      }
    }

    let moi7 = 0;
    for (let d = today - 6; d <= today; d++) {
      const set = newPlayersMap.get(d);
      if (set) moi7 += set.size;
    }

    const setNap30 = new Set();
    let vnd30 = 0;
    for (let d = today - 29; d <= today; d++) {
      const info = ordersByDay.get(d);
      if (info) {
        for (const pid of info.payers) setNap30.add(pid);
        vnd30 += info.totalVnd;
      }
    }

    const setNapTuTruoc = new Set();
    for (const ord of keptOrders) {
      setNapTuTruoc.add(ord.pid);
    }

    const tong = {
      nhanVat: nhanVatCount,
      vao7: setVao7.size,
      vao30: setVao30.size,
      moi7,
      nap30: setNap30.size,
      vnd30,
      napTuTruoc: setNapTuTruoc.size,
    };

    const result = {
      ok: true,
      tuNgay: ymd(logStart),
      homNay: ymd(today),
      days: daysList,
      cohorts,
      giuChan,
      capNghi,
      gio,
      tong,
      luc: nowSec,
    };

    cacheMap.set(cacheKey, {
      data: result,
      ts: nowMs,
      freshTs: fresh ? nowMs : (cached?.freshTs || 0),
    });

    return result;
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}
