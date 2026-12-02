#!/usr/bin/env node
/**
 * Pre-extracts animation durations, events, and setup-pose bones/slots for all
 * Spine (.skel / .json / .event) files in public/res/ into a compact static index
 * at public/src/spine_meta_index.json.
 *
 * Eliminates all blocking synchronous XMLHttpRequest(..., false) calls in
 * LuaHostExtensions.js (readSpineAnimations / readSpineEventFile) so switching
 * heroes, leveling up, and spawning effects on Web never freeze the UI thread.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const RES_DIR = path.join(ROOT, "public", "res");
const OUT_FILE = path.join(ROOT, "public", "src", "spine_meta_index.json");

// Load public/libs/spine21.js in a minimal window-like context to reuse parseSpine21Binary
globalThis.window = globalThis;
const spine21Code = fs.readFileSync(path.join(ROOT, "public", "libs", "spine21.js"), "utf8");
(new Function(spine21Code))();
const spineGlobal = globalThis.spine || globalThis.Spine21?.spine;
if (!spineGlobal?.parseSpine21Binary) {
  throw new Error("Could not load parseSpine21Binary from public/libs/spine21.js");
}

function round3(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

function spineTimelineDuration(timeline) {
  if (!timeline || typeof timeline !== "object") return 0;
  let duration = Number.isFinite(timeline.time) ? timeline.time : 0;
  for (const value of Object.values(timeline)) {
    const d = spineTimelineDuration(value);
    if (d > duration) duration = d;
  }
  return duration;
}

const utf8Decoder = new TextDecoder("utf-8");

function parseSpineEventBinary(bytes) {
  if (!bytes || bytes.length < 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const strTableOffset = view.getUint32(0, false);
  if (strTableOffset < 8 || strTableOffset + 4 > bytes.length) return null;

  const strCount = view.getUint32(strTableOffset, false);
  const strings = [];
  let sp = strTableOffset + 4;
  for (let i = 0; i < strCount; i++) {
    if (sp + 2 > bytes.length) return null;
    const len = view.getUint16(sp, false);
    sp += 2;
    if (sp + len > bytes.length) return null;
    strings.push(utf8Decoder.decode(bytes.subarray(sp, sp + len)));
    sp += len + 1;
  }

  let pos = 4;
  const eventDefCount = view.getUint32(pos, false);
  pos += 4;
  const eventDefs = [];
  for (let i = 0; i < eventDefCount; i++) {
    if (pos + 2 > strTableOffset) return null;
    const idx = view.getUint16(pos, false);
    pos += 2;
    eventDefs.push(strings[idx] || "");
  }

  if (pos + 4 > strTableOffset) return null;
  const animCount = view.getUint32(pos, false);
  pos += 4;
  const out = {};
  for (let i = 0; i < animCount; i++) {
    if (pos + 6 > strTableOffset) return null;
    const animIdx = view.getUint16(pos, false);
    pos += 2;
    const evCount = view.getUint32(pos, false);
    pos += 4;
    const animName = strings[animIdx] || "";
    const list = [];
    for (let j = 0; j < evCount; j++) {
      if (pos + 18 > strTableOffset) return null;
      const evDefIdx = view.getUint32(pos, false);
      pos += 4;
      const normTime = view.getFloat32(pos, false);
      pos += 4;
      const intVal = view.getInt32(pos, false);
      pos += 4;
      const floatVal = view.getFloat32(pos, false);
      pos += 4;
      const strIdx = view.getUint16(pos, false);
      pos += 2;
      const nt = Number.isFinite(normTime) ? round3(Math.max(0, Math.min(1, normTime))) : 0;
      const fv = Number.isFinite(floatVal) ? round3(floatVal) : 0;
      const sv = strings[strIdx] || "";
      const name = eventDefs[evDefIdx] || "";
      if (sv) list.push([nt, name, intVal, fv, sv]);
      else if (fv !== 0) list.push([nt, name, intVal, fv]);
      else if (intVal !== 0) list.push([nt, name, intVal]);
      else list.push([nt, name]);
    }
    if (animName && list.length > 0) out[animName] = list;
  }
  return out;
}

function packBone(bone) {
  const name = bone.name || "";
  const parent = bone.parent || "";
  const x = round3(bone.x || 0);
  const y = round3(bone.y || 0);
  const rot = round3(bone.rotation || 0);
  const sx = bone.scaleX !== undefined ? round3(bone.scaleX) : 1;
  const sy = bone.scaleY !== undefined ? round3(bone.scaleY) : 1;
  const shx = round3(bone.shearX || 0);
  const shy = round3(bone.shearY || 0);
  const tr = bone.transform === "onlyTranslation" ? 1 : 0;
  // Compact trailing defaults
  if (tr) return [name, parent, x, y, rot, sx, sy, shx, shy, 1];
  if (shx || shy) return [name, parent, x, y, rot, sx, sy, shx, shy];
  if (sx !== 1 || sy !== 1) return [name, parent, x, y, rot, sx, sy];
  if (rot) return [name, parent, x, y, rot];
  if (x || y) return [name, parent, x, y];
  if (parent) return [name, parent];
  return [name];
}

function walk(dir, relBase = "", out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith(".")) continue;
    const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === "vfx_webp") continue;
      walk(full, rel, out);
    } else if (ent.isFile() && /\.(skel|event)$/i.test(ent.name)) {
      out.push({ rel, full });
    }
  }
  return out;
}

const files = walk(RES_DIR).sort((a, b) => a.rel.localeCompare(b.rel));
const skels = {};
const events = {};
let skelCount = 0;
let eventCount = 0;
let failed = 0;

for (const { rel, full } of files) {
  const buf = fs.readFileSync(full);
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  if (/\.skel$/i.test(rel)) {
    try {
      const data = spineGlobal.parseSpine21Binary(bytes);
      if (!data) {
        failed++;
        continue;
      }
      const anims = {};
      for (const [animName, timeline] of Object.entries(data.animations || {})) {
        const dur = round3(Math.max(0.05, spineTimelineDuration(timeline)));
        const evs = [];
        for (const ev of Array.isArray(timeline?.events) ? timeline.events : []) {
          if (!ev || typeof ev.name !== "string") continue;
          const defaults = data.events?.[ev.name];
          const t = Number.isFinite(ev.time) ? round3(Math.max(0, ev.time)) : 0;
          const iv = ev.int ?? defaults?.int ?? 0;
          const fv = round3(ev.float ?? defaults?.float ?? 0);
          const sv = ev.string ?? defaults?.string ?? "";
          if (sv) evs.push([t, ev.name, iv, fv, sv]);
          else if (fv !== 0) evs.push([t, ev.name, iv, fv]);
          else if (iv !== 0) evs.push([t, ev.name, iv]);
          else evs.push([t, ev.name]);
        }
        evs.sort((a, b) => a[0] - b[0]);
        anims[animName] = evs.length > 0 ? [dur, evs] : dur;
      }

      // Only include setup pose bones/slots for hero/pet/monster skeletons (where getBonePosition/getSlotWorldPosition is used)
      // or skeletons with root_head / hit / weapon / attack bones to keep JSON lean while 100% accurate.
      const entry = { a: anims };
      const rawBones = Array.isArray(data.bones) ? data.bones : [];
      const rawSlots = Array.isArray(data.slots) ? data.slots : [];
      if (rawBones.length > 0) {
        entry.b = rawBones.map(packBone);
      }
      if (rawSlots.length > 0) {
        // Dedupe slots with empty bone
        const packedSlots = [];
        for (const s of rawSlots) {
          if (s && s.name && s.bone) packedSlots.push([s.name, s.bone]);
        }
        if (packedSlots.length > 0) entry.s = packedSlots;
      }
      skels[rel] = entry;
      skelCount++;
    } catch (err) {
      failed++;
      console.warn("[build_spine_meta_index] Failed skel:", rel, err?.message || err);
    }
  } else if (/\.event$/i.test(rel)) {
    try {
      const parsed = parseSpineEventBinary(bytes);
      if (parsed && Object.keys(parsed).length > 0) {
        events[rel] = parsed;
      } else {
        events[rel] = {};
      }
      eventCount++;
    } catch (err) {
      failed++;
      console.warn("[build_spine_meta_index] Failed event:", rel, err?.message || err);
    }
  }
}

const payload = JSON.stringify({ v: 1, skels, events });
fs.writeFileSync(OUT_FILE, payload, "utf8");
const gzSize = zlib.gzipSync(payload).length;
console.log(
  `[build_spine_meta_index] Wrote ${OUT_FILE}: skels=${skelCount}, events=${eventCount}, failed=${failed}, ` +
  `raw=${(payload.length / 1024).toFixed(1)} KiB, gzip=${(gzSize / 1024).toFixed(1)} KiB`
);
