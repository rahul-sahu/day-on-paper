// Tear-off coupons for the bottom of page 2, ported from dayonpaper/coupons.py. The bank is the
// same JSON file, bundled in at build time, and the pick by date is the same arithmetic.
import BANK from "../../../dayonpaper/data/coupons.json" with { type: "json" };
import type { Edition } from "../schema.js";
import { toordinal } from "./py.js";

type Weather = Edition["weather"];

export function tinyAdventure(day: string, weather: Weather): string {
  const gear: readonly string[] = weather?.gear ?? [];
  const a = BANK.adventures;
  const pool = [...a.any];
  if (gear.includes("umbrella")) pool.push(...a.rainy, ...a.rainy); // weight the weather-matched ones
  else if (gear.includes("sunglasses")) pool.push(...a.sunny, ...a.sunny);
  if (gear.includes("coat")) pool.push(...a.cold, ...a.cold);
  return pool[(toordinal(day) * 5) % pool.length]!;
}

export function compliment(day: string): string {
  const c = BANK.compliments;
  return c[(toordinal(day) * 3) % c.length]!;
}
