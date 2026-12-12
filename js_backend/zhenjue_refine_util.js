import { loadCfg } from "./runtime_env.js";

let _spec = null; // Map<string modelId, string[] attrIds>

function specMap() {
  if (_spec !== null) return _spec;

  _spec = new Map();
  try {
    const items = loadCfg("ZhenjueModel.json")?.items;
    for (const row of Object.values(items ?? {})) {
      if (row?.ID == null || typeof row.upUnitAttrStr !== "string" || !row.upUnitAttrStr.trim()) continue;
      const attrs = row.upUnitAttrStr.split(",").map((pair) => pair.split("|")[0].trim()).filter(Boolean);
      if (attrs.length) _spec.set(String(row.ID), attrs);
    }
  } catch {
    _spec.clear();
  }
  return _spec;
}

export function withZhenjueRefineDefaults(z) {
  if (!z || typeof z !== "object" || Object.keys(z.UpAttrData ?? {}).length) return z;

  const attrs = specMap().get(String(z.ModelId));
  if (!attrs) return z;

  return { ...z, UpAttrData: Object.fromEntries(attrs.map((attr) => [attr, 0])) };
}
