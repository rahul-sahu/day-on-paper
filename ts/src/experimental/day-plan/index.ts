// EXPERIMENT(day-plan): the one entry point the rest of the code calls. Off unless
// DAYONPAPER_DAY_PLAN=1, so the published paper is unchanged. To remove the experiment, see ./README.md.
import { clock } from "../../core/clock.js";
import type { Edition } from "../../schema.js";
import { planDay } from "./plan.js";
import { CSS, renderPageThree } from "./render.js";
import { DayPlanInput, SPEC_ADDENDUM } from "./schema.js";

export { SPEC_ADDENDUM };

export function enabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return ["1", "true", "yes", "on"].includes((env.DAYONPAPER_DAY_PLAN ?? "").trim().toLowerCase());
}

/** Now, rounded up to the next 5 minutes, as "HH:MM": the reader just woke up. */
function nowHHMM(d = clock.now()): string {
  const m = Math.ceil((d.getHours() * 60 + d.getMinutes()) / 5) * 5;
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export type PageThree =
  | { ok: true; html: string; css: string; unplaced: number }
  | { ok: false; errors: { field: string; problem: string }[] };

/** Page three for this edition, or null when the experiment is off or there is no day_plan. */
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
    bedtime: input.bedtime,
    meetings: edition.schedule.map((e) => ({ start: e.start, end: e.end, title: e.title, important: e.important })),
    tasks: input.tasks,
  });
  return { ok: true, html: renderPageThree(plan, input.headline), css: CSS, unplaced: plan.unplaced.length };
}
