const dirty = new Map();

export function markAvatarDirty(playerId) {
  const pid = String(playerId ?? "").trim();
  if (!pid) return;
  dirty.delete(pid);
  dirty.set(pid, Date.now());
  if (dirty.size > 5000) {
    const oldest = dirty.keys().next().value;
    if (oldest !== undefined) {
      dirty.delete(oldest);
    }
  }
}

export function takeAvatarDirty(playerId) {
  const pid = String(playerId ?? "").trim();
  if (!pid || !dirty.has(pid)) return false;
  const ts = dirty.get(pid);
  dirty.delete(pid);
  if (Date.now() - ts < 24 * 60 * 60 * 1000) {
    return true;
  }
  return false;
}
