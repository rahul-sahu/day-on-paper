// Page three (optional): "Plan for the Day". The one entry point the rest of the code calls.
//
// Off unless the reader turns it on (save_day_plan_preference writes [day_plan] enabled = true to
// config.toml), so the paper is the usual two pages for everyone else. DAYONPAPER_DAY_PLAN=1 or =0
// overrides the setting, for testing.
//
// The setting is read straight from config.toml rather than through config.load(), which keeps
// the Python port's settings shape (and its parity tests) unchanged.
import { existsSync, readFileSync } from "node:fs";
import { clock } from "../core/clock.js";
import { configPath, loadsToml, saveSettings } from "../core/config.js";
import type { Edition } from "../schema.js";
import { planDay } from "./plan.js";
import { CSS, renderPageThree } from "./render.js";
import { DayPlanInput, SPEC_ADDENDUM } from "./schema.js";

export { SPEC_ADDENDUM };

const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/;
const ON = ["1", "true", "yes", "on"], OFF = ["0", "false", "no", "off"];

export interface Settings { enabled: boolean; bedtime: string }

/** The reader's [day_plan] settings, or the defaults (off, 23:00) when there are none. */
export function settings(path = configPath()): Settings {
  const out: Settings = { enabled: false, bedtime: "23:00" };
  try {
    if (!existsSync(path)) return out;
    const s = loadsToml(readFileSync(path, "utf-8")).day_plan as Record<string, unknown> | undefined;
    if (s && typeof s === "object") {
      if (s.enabled === true) out.enabled = true;
      if (typeof s.bedtime === "string" && HHMM.test(s.bedtime)) out.bedtime = s.bedtime.padStart(5, "0");
    }
  } catch { /* an unreadable config means page three stays off */ }
  return out;
}

export function enabled(env: NodeJS.ProcessEnv = process.env, path?: string): boolean {
  const e = (env.DAYONPAPER_DAY_PLAN ?? "").trim().toLowerCase();
  if (ON.includes(e)) return true;
  if (OFF.includes(e)) return false;
  return settings(path).enabled;
}

export const DESCRIPTION = [
  "Turn page three, \"Plan for the Day\", on or off. When on, each paper gets a third page: a",
  "practical plan from the reader's wake-up time, calendar and the tasks you find in their email,",
  "with buffers, breaks, meals, a catch-up block and a wind-down. `bedtime` is optional ('HH:MM', 24h).",
].join("\n");

/** save_day_plan_preference: the reader switches page three on or off. */
export function savePreference(a: { enabled: boolean; bedtime?: string }, path?: string): Record<string, unknown> {
  if (typeof a.enabled !== "boolean") return { ok: false, error: "enabled must be true or false" };
  const changes: Record<string, string | boolean> = { "day_plan.enabled": a.enabled };
  const bed = (a.bedtime ?? "").trim();
  if (bed) {
    if (!HHMM.test(bed)) return { ok: false, error: "bedtime: use 24-hour 'HH:MM', e.g. '23:00'" };
    changes["day_plan.bedtime"] = bed.padStart(5, "0");
  }
  const saved = saveSettings(changes, path);
  const s = settings(saved);
  return { ok: true, saved_to: saved, day_plan: s.enabled, bedtime: s.bedtime,
    next: s.enabled ? "From the next paper on, call get_newspaper_spec again: it explains day_plan." : "Papers are back to two pages." };
}

/** Now, rounded up to the next 5 minutes, as "HH:MM": the reader just woke up. */
function nowHHMM(d = clock.now()): string {
  const m = Math.ceil((d.getHours() * 60 + d.getMinutes()) / 5) * 5;
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export type PageThree =
  | { ok: true; html: string; css: string; unplaced: number }
  | { ok: false; errors: { field: string; problem: string }[] };

/** Page three for this edition, or null when it is off or the edition has no day_plan. */
export function pageThree(rawEdition: unknown, edition: Edition): PageThree | null {
  if (!enabled()) return null;
  const raw = rawEdition && typeof rawEdition === "object" ? (rawEdition as Record<string, unknown>).day_plan : undefined;
  if (raw === undefined || raw === null) return null;
  const r = DayPlanInput.safeParse(raw);
  if (!r.success) {
    return { ok: false, errors: r.error.issues.map((i) => ({ field: ["day_plan", ...i.path.map(String)].join("."), problem: i.message })) };
  }
  const input = r.data;
  const plan = planDay({
    wake: input.wake ?? nowHHMM(),
    bedtime: input.bedtime ?? settings().bedtime,
    meetings: edition.schedule.map((e) => ({ start: e.start, end: e.end, title: e.title, important: e.important })),
    tasks: input.tasks,
  });
  return { ok: true, html: renderPageThree(plan, input.headline), css: CSS, unplaced: plan.unplaced.length };
}
