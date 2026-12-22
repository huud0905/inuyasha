// Dấu "đang chạy": tạo khi máy chủ bắt đầu phục vụ, xoá khi tắt êm. Lần sau còn thấy dấu này nghĩa là lần trước tắt đột ngột.
import fs from "node:fs";
import path from "node:path";
import { recordError, peekBufferedErrors, restoreBufferedErrors } from "./error_log.js";

let file = "";
let startedAt = 0;

function markerPath(dir, nodeId) {
  return path.join(dir, `.inu_run_${String(nodeId || "node").replace(/[^\w-]/g, "")}.log`);
}
function vnTime(ms) {
  return new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date(ms));
}

export function beginRunState({ dir, nodeId }) {
  if (file) return false;
  file = markerPath(dir, nodeId);
  startedAt = Date.now();

  let prev = null;
  try {
    if (fs.existsSync(file)) {
      prev = JSON.parse(fs.readFileSync(file, "utf8"));
    }
  } catch {}

  let foundAbrupt = false;
  if (prev && typeof prev === "object" && Number.isFinite(prev.startedAt)) {
    foundAbrupt = true;
    if (Array.isArray(prev.rows)) {
      restoreBufferedErrors(prev.rows);
    }
    recordError({
      kind: "may_chu",
      source: "Khởi động lại",
      message: prev.reason ? `Lần chạy trước tắt đột ngột: ${prev.reason}` : "Lần chạy trước tắt đột ngột (hết bộ nhớ, mất điện hoặc bị buộc dừng)",
      detail: {
        chay_tu: vnTime(prev.startedAt),
        tat_luc: Number.isFinite(prev.at) ? vnTime(prev.at) : "không rõ"
      }
    });
  }

  try {
    fs.writeFileSync(file, JSON.stringify({ startedAt }), "utf8");
  } catch {}

  return foundAbrupt;
}

export function markAbnormalExit(reason, fallback = null) {
  let target = file;
  if (!target && fallback && fallback.dir) {
    target = markerPath(fallback.dir, fallback.nodeId);
  }
  if (!target) return false;

  let prevStarted = startedAt;
  try {
    if (!prevStarted && fs.existsSync(target)) {
      const data = JSON.parse(fs.readFileSync(target, "utf8"));
      if (data && Number.isFinite(data.startedAt)) {
        prevStarted = data.startedAt;
      }
    }
  } catch {}

  const finalStarted = prevStarted || Date.now();
  const payload = {
    startedAt: finalStarted,
    at: Date.now(),
    reason: String(reason || "").slice(0, 300),
    rows: peekBufferedErrors()
  };

  try {
    fs.writeFileSync(target, JSON.stringify(payload), "utf8");
    return true;
  } catch {
    return false;
  }
}

export function endRunState() {
  if (file) {
    try {
      fs.unlinkSync(file);
    } catch {}
  }
  file = "";
  startedAt = 0;
}
