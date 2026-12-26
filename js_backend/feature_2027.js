// Ngày tự bật boss chung, quà người quay lại, nhiệm vụ hội
import { nowTs } from "./runtime_env.js";

// 2027-01-11T00:00:00+07:00 (Giây Unix)
const DEFAULT_2027_FROM = Math.floor(
  new Date("2027-01-11T00:00:00+07:00").getTime() / 1000
);

const envVal = Number(process.env.INU_FEATURE_2027_FROM);

export const FEATURE_2027_FROM =
  Number.isFinite(envVal) && envVal > 0 ? envVal : DEFAULT_2027_FROM;

export function feature2027On(now = nowTs()) {
  return now >= FEATURE_2027_FROM;
}
