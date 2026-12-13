// The day strip and the clock times, ported from dayonpaper/render.py (day_bar, _mins, _ampm).
import type { Edition } from "../schema.js";
import { divmod, pyRound } from "./py.js";

export type Event = Edition["schedule"][number];

/** "HH:MM" -> minutes since midnight. */
export function mins(hhmm: string): number {
  const [h, m] = hhmm.split(":") as [string, string];
  return parseInt(h, 10) * 60 + parseInt(m, 10);
}

/** "14:05" -> "2:05p". */
export function ampm(hhmm: string): string {
  return clock(mins(hhmm));
}

/** Minutes since midnight -> "2:05p" (forecast.py's _t does the same from minutes). */
export function clock(total: number): string {
  const [h, m] = divmod(total, 60);
  return `${(h % 12) || 12}:${String(m).padStart(2, "0")}` + (h < 12 ? "a" : "p");
}

export interface DayBar {
  ticks: { label: string; left: number }[];
  blocks: { e: Event; lane: number; left: number; width: number }[];
  lanes: number;
}

/** Python's sorted() by (start, end): a stable sort on the two strings. */
function byStartEnd(schedule: readonly Event[]): Event[] {
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return schedule.map((e, i) => [e, i] as const)
    .sort(([a, i], [b, j]) => cmp(a.start, b.start) || cmp(a.end, b.end) || i - j)
    .map(([e]) => e);
}

/** A compact horizontal view of the day: one lane per overlap, like a weather radar strip. */
export function dayBar(schedule: readonly Event[]): DayBar {
  if (schedule.length === 0) return { ticks: [], blocks: [], lanes: 0 };
  const first = Math.floor(Math.min(...schedule.map((e) => mins(e.start))) / 60);
  const last = Math.ceil(Math.max(...schedule.map((e) => mins(e.end))) / 60);
  const lo = Math.max(Math.min(first, 8), 0);
  const hi = Math.min(Math.max(last, 18), 24);
  const span = (hi - lo) * 60;
  const lanes: number[] = [];
  const blocks: DayBar["blocks"] = [];
  for (const e of byStartEnd(schedule)) {
    const s = mins(e.start);
    const t = Math.max(mins(e.end), mins(e.start) + 15);
    let lane = lanes.findIndex((end) => end <= s);
    if (lane === -1) {
      lanes.push(t);
      lane = lanes.length - 1;
    } else {
      lanes[lane] = t;
    }
    blocks.push({
      e, lane,
      left: pyRound((100 * (Math.max(s, lo * 60) - lo * 60)) / span, 2),
      width: pyRound((100 * (Math.min(t, hi * 60) - Math.max(s, lo * 60))) / span, 2),
    });
  }
  const ticks: DayBar["ticks"] = [];
  for (let h = lo; h < hi + 1; h += hi - lo <= 12 ? 1 : 2) {
    ticks.push({ label: `${(h % 12) || 12}${h < 12 ? "a" : "p"}`, left: pyRound((100 * (h - lo) * 60) / span, 2) });
  }
  return { ticks, blocks, lanes: Math.min(lanes.length, 3) };
}
