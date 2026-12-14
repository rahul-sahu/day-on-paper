// Page three (optional): lays out a practical day. Pure code, no AI: given when the reader woke,
// today's meetings and a list of tasks, it works out every time on page three.
//
// "Practical" means not edge to edge. The rules, in one place so they are easy to tune:
const RULES = {
  gettingReady: 45, // wake up, wash up, breakfast
  warmUp: 15, // coffee, glance at the inbox and this page
  pad: 1.25, // tasks take longer than we think: +25%, rounded up to 5 minutes
  afterMeeting: 10, // washroom, water, notes, walk to the next thing
  breakEvery: 90, // minutes of task work before a break
  breakLength: 15,
  lunch: { length: 45, prefer: 12 * 60 + 30, from: 11 * 60 + 30, to: 14 * 60 + 30 },
  dinner: { length: 45, prefer: 19 * 60, from: 18 * 60, to: 20 * 60 + 30 },
  catchUp: { length: 30, prefer: 16 * 60 + 30, from: 15 * 60, to: 18 * 60 },
  windDown: 45, // screens down, tomorrow's clothes out
  minOpen: 20, // gaps shorter than this are breathing room, not "open time"
} as const;

export { RULES };

export type Kind = "routine" | "meeting" | "buffer" | "task" | "break" | "meal" | "catchup" | "open" | "winddown";

export interface Block {
  start: number; // minutes since midnight
  end: number;
  kind: Kind;
  label: string;
  note?: string;
  priority?: "must" | "should" | "could";
  from?: string;
}

export interface Meeting { start: string; end: string; title: string; important?: boolean }
export interface Task { title: string; minutes: number; priority: "must" | "should" | "could"; from: string; focus: boolean; note: string }

export interface DayPlan {
  wake: number;
  bedtime: number;
  blocks: Block[];
  unplaced: Task[];
  warnings: string[];
  totals: { tasks: number; meetings: number; breathing: number };
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};
const roundUp5 = (n: number) => Math.ceil(n / 5) * 5;
export const padded = (minutes: number) => roundUp5(minutes * RULES.pad);

/** Free stretches of [from, to) not covered by any block. */
function gaps(blocks: Block[], from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  let t = from;
  for (const b of [...blocks].sort((a, b) => a.start - b.start)) {
    if (b.end <= t) continue;
    if (b.start >= to) break;
    if (b.start > t) out.push([t, Math.min(b.start, to)]);
    t = Math.max(t, b.end);
  }
  if (t < to) out.push([t, to]);
  return out;
}

/** The free slot of `length` closest to `prefer`, inside [from, to), or null. */
function nearest(blocks: Block[], length: number, prefer: number, from: number, to: number): number | null {
  let best: number | null = null;
  for (const [a, b] of gaps(blocks, from, to)) {
    if (b - a < length) continue;
    const start = Math.min(Math.max(prefer, a), b - length); // as close to `prefer` as this gap allows
    if (best === null || Math.abs(start - prefer) < Math.abs(best - prefer)) best = start;
  }
  return best;
}

const RANK = { must: 0, should: 1, could: 2 } as const;

export function planDay(opts: { wake: string; bedtime: string; meetings: Meeting[]; tasks: Task[] }): DayPlan {
  const wake = toMin(opts.wake);
  let bed = toMin(opts.bedtime);
  if (bed <= wake) bed += 24 * 60; // a bedtime after midnight
  const warnings: string[] = [];
  const blocks: Block[] = [];

  // 1. Getting going: nobody is productive the minute they wake up.
  const ready = Math.min(wake + RULES.gettingReady, bed);
  blocks.push({ start: wake, end: ready, kind: "routine", label: "Wake up, wash up, breakfast" });
  const warm = Math.min(ready + RULES.warmUp, bed);
  if (warm > ready) blocks.push({ start: ready, end: warm, kind: "routine", label: "Coffee, inbox glance, read this page" });

  // 2. Meetings are fixed. Each gets a short buffer after it, unless the next one starts first.
  //    Focus holds ("Focus block", "Deep work", "Heads down") are not meetings: they are time for tasks.
  const HOLD = /\b(focus|deep work|heads[- ]?down|no meetings?)\b/i;
  const meetings = [...opts.meetings]
    .filter((m) => !HOLD.test(m.title))
    .map((m) => ({ ...m, s: toMin(m.start), e: toMin(m.end) }))
    .filter((m) => m.e > m.s && m.e > wake && m.s < bed)
    .sort((a, b) => a.s - b.s);
  const MEAL = /\b(lunch|dinner|supper)\b/i; // a meal already on the calendar is the meal
  const onCalendar = { lunch: false, dinner: false };
  for (const [i, m] of meetings.entries()) {
    const meal = MEAL.exec(m.title)?.[1]?.toLowerCase();
    if (meal) {
      onCalendar[meal === "lunch" ? "lunch" : "dinner"] = true;
      blocks.push({ start: Math.max(m.s, wake), end: Math.min(m.e, bed), kind: "meal", label: m.title });
      continue;
    }
    if (m.s < warm) warnings.push(`${m.title} starts before you're up and running.`);
    blocks.push({ start: Math.max(m.s, wake), end: Math.min(m.e, bed), kind: "meeting", label: m.title,
      ...(m.important ? { note: "important" } : {}) });
    const next = meetings[i + 1];
    const bufEnd = Math.min(m.e + RULES.afterMeeting, next ? next.s : Infinity, bed);
    if (bufEnd > m.e) blocks.push({ start: m.e, end: bufEnd, kind: "buffer", label: "Buffer: water, washroom, notes" });
    else if (next && next.s < m.e && !MEAL.test(next.title)) warnings.push(`“${m.title}” overlaps “${next.title}”: pick one.`);
  }

  // 3. Wind down before bed.
  const wd = Math.max(bed - RULES.windDown, warm);
  if (bed > wd) blocks.push({ start: wd, end: bed, kind: "winddown", label: "Wind down: screens off, set up tomorrow" });

  // 4. Meals and a catch-up block, placed around the meetings.
  const place = (spec: { length: number; prefer: number; from: number; to: number }, kind: Kind, label: string, short?: string) => {
    let s = nearest(blocks, spec.length, spec.prefer, Math.max(spec.from, warm), Math.min(spec.to, wd));
    if (s !== null) return blocks.push({ start: s, end: s + spec.length, kind, label });
    if (short) {
      s = nearest(blocks, 20, spec.prefer, Math.max(spec.from, warm), Math.min(spec.to, wd));
      if (s !== null) return blocks.push({ start: s, end: s + 20, kind, label: short });
      warnings.push(`No room for ${kind === "meal" ? label.toLowerCase() : "it"}: eat between things.`);
    }
    return 0;
  };
  if (!onCalendar.lunch && wake < RULES.lunch.to && bed > RULES.lunch.from) place(RULES.lunch, "meal", "Lunch, away from the screen", "Quick lunch");
  if (!onCalendar.dinner && wake < RULES.dinner.to && bed > RULES.dinner.from) place(RULES.dinner, "meal", "Dinner", "Quick dinner");
  if (wake < RULES.catchUp.to && bed > RULES.catchUp.from) place(RULES.catchUp, "catchup", "Catch-up: whatever ran over");

  // 5. Tasks: must before should before could; deep work first so it gets the fresh morning.
  //    Each fills the earliest gap that fits it with its slack; a break after 90 working minutes.
  const order = opts.tasks.map((t, i) => ({ t, i }))
    .sort((a, b) => RANK[a.t.priority] - RANK[b.t.priority] || Number(b.t.focus) - Number(a.t.focus) || a.i - b.i);
  const unplaced: Task[] = [];
  for (const { t } of order) {
    const need = padded(t.minutes);
    let done = false;
    for (const [a, b] of gaps(blocks, warm, wd)) {
      // working minutes since the last rest, counting tasks that end right where this gap starts
      let run = 0, cursor = a;
      for (const x of [...blocks].sort((p, q) => q.end - p.end)) {
        if (x.end !== cursor || x.kind !== "task") continue;
        run += x.end - x.start;
        cursor = x.start;
      }
      let s = a;
      if (run + need > RULES.breakEvery && run > 0) s = a + RULES.breakLength;
      if (s + need > b) continue;
      if (s > a) blocks.push({ start: a, end: s, kind: "break", label: "Break: stretch, water, washroom" });
      blocks.push({ start: s, end: s + need, kind: "task", label: t.title, priority: t.priority, from: t.from,
        ...(t.note ? { note: t.note } : {}) });
      done = true;
      break;
    }
    if (!done) unplaced.push(t);
  }

  // 6. What's left is open time: rest, a walk, or a task from the "didn't fit" list.
  for (const [a, b] of gaps(blocks, wake, bed)) {
    if (b - a >= RULES.minOpen) blocks.push({ start: a, end: b, kind: "open", label: "Open time" });
  }
  if (unplaced.some((t) => t.priority === "must")) warnings.push("Some musts didn't fit: move a meeting or ask for more time.");

  blocks.sort((a, b) => a.start - b.start || a.end - b.end);
  const sum = (k: Kind[]) => blocks.filter((b) => k.includes(b.kind)).reduce((n, b) => n + b.end - b.start, 0);
  return {
    wake, bedtime: bed, blocks, unplaced, warnings,
    totals: { tasks: sum(["task"]), meetings: sum(["meeting"]), breathing: sum(["buffer", "break", "catchup", "open"]) },
  };
}
