import { loadCfg, nowTs, parseLuaItemsTable } from "./runtime_env.js";

// tự bật 0h 18/1/2027 giờ Việt Nam
export const PET_SKILL_OPEN_AT = Math.floor(Date.parse("2027-01-18T00:00:00+07:00") / 1000);

const PET_SKILL_SLOTS_BY_TIER = [0, 0, 0, 1, 2, 3];

let skillById = null;
let skillByBookMap = null;
let petModelMap = null;

function ensureSkills() {
  if (skillById && skillByBookMap) return;

  const rawSkills = parseLuaItemsTable(loadCfg("PetSkillModel.lua"));
  const rawGoods = parseLuaItemsTable(loadCfg("GoodsModel.lua"));

  if (!rawSkills || Object.keys(rawSkills).length === 0) return;
  if (!rawGoods || Object.keys(rawGoods).length === 0) return;

  // Anh xa sach tu GoodsModel (typeID 1614 -> outputModelID)
  const bookBySkillId = new Map();
  for (const key of Object.keys(rawGoods)) {
    const g = rawGoods[key];
    if (Number(g.typeID) === 1614 && g.outputModelID) {
      bookBySkillId.set(Number(g.outputModelID), Number(g.ID));
    }
  }

  const sMap = new Map();
  const bMap = new Map();
  const passiveBuffRegex = /^\d+\|\d+$/;

  for (const key of Object.keys(rawSkills)) {
    const s = rawSkills[key];
    const buff = typeof s.buffID === "string" ? s.buffID.trim() : String(s.buffID ?? "").trim();
    if (!passiveBuffRegex.test(buff)) continue;

    const [codeStr, valStr] = buff.split("|");
    const skillId = Number(s.skillID);
    const typeId = Number(s.skillTypeID);
    const lv = Number(String(skillId).slice(-2));
    const code = Number(codeStr);
    const value = Number(valStr);
    const bookId = bookBySkillId.get(skillId) ?? 0;

    const row = { skillId, typeId, lv, code, value, bookId };
    sMap.set(skillId, row);
    if (bookId > 0) {
      bMap.set(bookId, row);
    }
  }

  if (sMap.size === 0) return;

  skillById = sMap;
  skillByBookMap = bMap;
}

function ensurePetModel() {
  if (petModelMap) return;

  const rawPets = parseLuaItemsTable(loadCfg("PetModel.lua"));
  if (!rawPets || Object.keys(rawPets).length === 0) return;

  const pMap = new Map();
  for (const key of Object.keys(rawPets)) {
    const p = rawPets[key];
    pMap.set(Number(p.ID), p);
  }

  if (pMap.size === 0) return;
  petModelMap = pMap;
}

export function petSkillOpenAt() {
  const envVal = process.env.INU_PET_SKILL_OPEN_AT;
  if (envVal !== undefined && envVal !== null && envVal !== "") {
    const num = Number(envVal);
    if (Number.isFinite(num) && num >= 0) {
      return num;
    }
  }
  return PET_SKILL_OPEN_AT;
}

export function isPetSkillOpen(nowSec = nowTs()) {
  const openAt = petSkillOpenAt();
  return openAt > 0 && nowSec >= openAt;
}

export function petSkillRow(skillId) {
  if (!skillId) return null;
  ensureSkills();
  if (!skillById) return null;
  return skillById.get(Number(skillId)) ?? null;
}

export function petSkillByBook(goodsModelId) {
  if (!goodsModelId) return null;
  ensureSkills();
  if (!skillByBookMap) return null;
  return skillByBookMap.get(Number(goodsModelId)) ?? null;
}

export function petSkillSlotCount(petModelId) {
  if (!petModelId) return 0;
  ensurePetModel();
  if (!petModelMap) return 0;
  const row = petModelMap.get(Number(petModelId));
  if (!row) return 0;
  const valueLv = Number(row.valueLv) || 0;
  if (valueLv < 1 || valueLv > PET_SKILL_SLOTS_BY_TIER.length) return 0;
  return PET_SKILL_SLOTS_BY_TIER[valueLv - 1] || 0;
}

export function petSkillSlots(pet) {
  const petModelId = pet ? (pet.ModelId ?? pet.PetModelId) : 0;
  const count = petSkillSlotCount(petModelId);
  if (count <= 0) return [];

  const rawSlots = pet && Array.isArray(pet.SkillSlots) ? pet.SkillSlots : [];
  const result = [];
  const seenTypes = new Set();

  for (let i = 0; i < count; i++) {
    const rawId = Number(rawSlots[i]) || 0;
    if (!rawId) {
      result.push(0);
      continue;
    }
    const row = petSkillRow(rawId);
    if (!row) {
      result.push(0);
      continue;
    }
    if (seenTypes.has(row.typeId)) {
      result.push(0);
      continue;
    }
    seenTypes.add(row.typeId);
    result.push(row.skillId);
  }
  return result;
}

export function petSkillAttrStr(pet) {
  if (!isPetSkillOpen()) return "";
  const slots = petSkillSlots(pet);
  if (!slots.length) return "";

  const parts = [];
  for (const skillId of slots) {
    if (skillId > 0) {
      const row = petSkillRow(skillId);
      if (row) {
        parts.push(`${row.code}|${row.value}`);
      }
    }
  }
  return parts.join(",");
}

export function petSkillBooksOf(pet) {
  const books = {};
  if (!pet || !Array.isArray(pet.SkillSlots)) return books;

  for (const raw of pet.SkillSlots) {
    const rawId = Number(raw) || 0;
    if (!rawId) continue;
    const row = petSkillRow(rawId);
    if (row && row.bookId > 0) {
      books[row.bookId] = (books[row.bookId] || 0) + 1;
    }
  }
  return books;
}

// Chọn 1 sách theo lv và n
export function petSkillPickBook(lv, n) {
  ensureSkills();
  if (!skillByBookMap) return 0;
  const rows = Array.from(skillByBookMap.values())
    .filter((row) => row.lv === Number(lv))
    .sort((a, b) => a.typeId - b.typeId);
  if (!rows.length) return 0;
  const index = (Math.abs(Math.trunc(Number(n) || 0)) % rows.length * 11 + Number(lv) * 5) % rows.length;
  return rows[index].bookId;
}

// Chuỗi quà tặng sách kỹ năng
export function petSkillGiftStr(lv, n) {
  const id = petSkillPickBook(lv, n);
  return id ? `1614,${id},1` : "";
}

export function petSkillClientConfig() {
  return {
    OpenAt: petSkillOpenAt(),
    Slots: [...PET_SKILL_SLOTS_BY_TIER],
  };
}
