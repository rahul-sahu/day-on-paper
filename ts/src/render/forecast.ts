// Your calendar, reported like the weather, ported from dayonpaper/forecast.py. Computed from the
// schedule, never written by a model, so it can't invent a meeting.
import { clock, mins, type Event } from "./daybar.js";
import { divmod, PyError, pyRound } from "./py.js";

function dur(total: number): string {
  const [h, m] = divmod(total, 60);
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}

export const FOCUS_WORDS = ["focus", "deep work", "heads down", "heads-down", "no meetings"];

export const CONDITIONS: [number, string, string][] = [ // (max meeting hours, condition, one-liner)
  [0.01, "Clear skies", "Not a meeting in sight. Visibility: unlimited."],
  [2, "Mostly sunny", "A few scattered meetings; plenty of blue sky between them."],
  [4, "Partly cloudy", "Steady meetings, with sunny breaks if you guard them."],
  [6, "Heavy meeting front", "Back-to-backs rolling in. Pack snacks."],
  [99, "Severe calendar warning", "Seek shelter between meetings. Hydrate."],
];

export interface Forecast {
  condition: string;
  line: string;
  details: string[];
  meeting_hours: number;
  meetings: number;
}

/** Python's sorted() with a number key: stable. */
const sortedByStart = (xs: Event[]) =>
  xs.map((e, i) => [e, i] as const).sort(([a, i], [b, j]) => mins(a.start) - mins(b.start) || i - j).map(([e]) => e);

const lastEnd = (run: Event[]) => Math.max(...run.map((x) => mins(x.end)));

export function calendarForecast(schedule: readonly Event[], dayStart = 9 * 60, dayEnd = 18 * 60): Forecast {
  const meetings = sortedByStart(schedule.filter((e) => e.with.length > 0));
  // your own focus blocks are focus time, not busy time
  const busy = sortedByStart(schedule.filter((e) => !FOCUS_WORDS.some((k) => e.title.toLowerCase().includes(k))));
  let total = 0;
  for (const e of meetings) total += mins(e.end) - mins(e.start);
  const hours = total / 60;
  const found = CONDITIONS.find(([h]) => hours <= h);
  // Python's next() on an empty generator; build() fails the same way
  if (!found) throw new PyError("StopIteration", `${hours} meeting hours is past every forecast`);
  const [, cond, line] = found;
  const details: string[] = [];

  // heaviest front: longest run of meetings with <=10 min gaps
  let best: Event[] = [];
  let run: Event[] = [];
  for (const e of meetings) {
    if (run.length && mins(e.start) - lastEnd(run) > 10) run = [];
    run.push(e);
    if (run.length > best.length || (run.length === best.length && run.length &&
        lastEnd(run) - mins(run[0]!.start) > (best.length ? lastEnd(best) - mins(best[0]!.start) : 0))) {
      best = [...run];
    }
  }
  if (best.length >= 2) {
    details.push(`Heaviest front ${clock(mins(best[0]!.start))}–${clock(lastEnd(best))}: ${best.length} meetings back to back.`);
  }

  // clearing
  if (meetings.length) {
    const last = lastEnd(meetings);
    details.push(last <= 12 * 60 + 30 ? "Clears by lunch; afternoon looks bright." : `Clearing after ${clock(last)}.`);
  }

  // best focus window inside working hours
  let t = dayStart;
  const gaps: [number, number][] = [];
  for (const e of busy) {
    const s = mins(e.start), f = mins(e.end);
    if (f <= dayStart || s >= dayEnd) continue;
    if (s - t >= 45) gaps.push([t, s]);
    t = Math.max(t, f);
  }
  if (dayEnd - t >= 45) gaps.push([t, dayEnd]);
  if (gaps.length) {
    let [a, b] = gaps[0]!; // max() keeps the first of equals
    for (const g of gaps) if (g[1] - g[0] > b - a) [a, b] = g;
    details.push(`Best window for focus: ${clock(a)}–${clock(b)} (${dur(b - a)}).`);
  } else if (busy.length) {
    details.push("No focus window over 45 minutes. Protect tomorrow.");
  }

  return { condition: cond, line, details: details.slice(0, 3), meeting_hours: pyRound(hours, 1), meetings: meetings.length };
}
