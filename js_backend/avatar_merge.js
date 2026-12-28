const DEEP_KEYS = new Set([
  "GoodsInfo",
  "RebornGoodsList",
  "DemonFashionDebris",
  "GoodsZhenjueDebrisInfo",
  "TreasureDebrisInfo",
  "PlayerInfo",
]);

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

export function mergeAvatarDiff(target, src) {
  if (!isPlainObject(target) || !isPlainObject(src)) return target;
  for (const [k, v] of Object.entries(src)) {
    if (DEEP_KEYS.has(k) && isPlainObject(v) && isPlainObject(target[k])) {
      target[k] = { ...target[k], ...v };
    } else {
      target[k] = v;
    }
  }
  return target;
}

export function mergeAvatars(...sources) {
  return sources.reduce(mergeAvatarDiff, {});
}
