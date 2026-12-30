// Ngày tự bật boss chung, quà người quay lại, nhiệm vụ hội
import { nowTs } from "./runtime_env.js";

// Boss chung & quà người quay lại: 0h 1/1/2027 giờ VN (1798736400)
const DEFAULT_2027_FROM = 1798736400;
const envVal = Number(process.env.INU_FEATURE_2027_FROM);

export const FEATURE_2027_FROM =
  Number.isFinite(envVal) && envVal > 0 ? envVal : DEFAULT_2027_FROM;

export function feature2027On(now = nowTs()) {
  return now >= FEATURE_2027_FROM;
}

// Nhiệm vụ hội hằng tuần: 0h thứ Hai 4/1/2027 giờ VN (1798995600)
const DEFAULT_GUILD_WEEK_FROM = 1798995600;
const envGuildWeekVal = Number(process.env.INU_GUILD_WEEK_FROM);

export const GUILD_WEEK_FROM =
  Number.isFinite(envGuildWeekVal) && envGuildWeekVal > 0
    ? envGuildWeekVal
    : DEFAULT_GUILD_WEEK_FROM;

export function guildWeekOn(now = nowTs()) {
  return now >= GUILD_WEEK_FROM;
}
