const rateMap = new Map();

export function overLimit(key, max, windowMs, nowMs = Date.now()) {
  if (rateMap.size > 4000) {
    for (const [k, v] of rateMap.entries()) {
      if (nowMs > v.resetAt) rateMap.delete(k);
    }
    // Chặn tràn RAM khi bị flood key/IP; Map giữ nguyên thứ tự chèn.
    while (rateMap.size > 20000) {
      const oldestKey = rateMap.keys().next().value;
      if (oldestKey === undefined) break;
      rateMap.delete(oldestKey);
    }
  }
  let bucket = rateMap.get(key);
  if (!bucket || nowMs > bucket.resetAt) {
    bucket = { count: 0, resetAt: nowMs + windowMs };
    rateMap.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count > max;
}

export function sendsOtp(pathLower) {
  if (typeof pathLower !== "string") return false;
  if (
    pathLower === "/api/portal/register/send-otp" ||
    pathLower === "/api/portal/forgot-password/request"
  ) {
    return true;
  }
  if (!pathLower.startsWith("/api/sdk/") && !pathLower.startsWith("/sdk/")) {
    return false;
  }
  const parts = pathLower.split("/").filter(Boolean);
  const action = parts[parts.length - 1] || "";
  return action === "register_otp_send" || action === "otp_send" || action === "pwdfindback";
}
