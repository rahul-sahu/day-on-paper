// Birthdays and anniversaries, today and the next N days: ported from dayonpaper/occasions.py.
// Dates are "YYYY-MM-DD" text, as the schema has them. The Python's quirks are kept on purpose
// (see the notes on each function); test/logic.golden.test.ts keeps the results, which matched it.
import { PyError, pyStr, strftime } from "../render/py.js";
import { daysBetween, pyDate, pyGet, pyInt, pyItem, pyMod, pyOr, pyStrip, pyStripChars, pyTruthy, strptimeYmd, ymd } from "./py.js";

export interface Occasion {
  name: string;
  kind: "birthday" | "anniversary";
  days_away: number;
  when: string;
  detail: string;
  likes: unknown;
  relation: unknown;
}

/** A person from the config: name, relation, birthday or anniversary as "1990-12-18" or "12-18", likes. */
export type Person = Record<string, unknown>;

/**
 * _parse: "1990-12-18" is (1990, 12, 18) and "12-18" is (None, 12, 18). Parts go through int(), so
 * " 12", "+12", "1_2" and digits of any script count. With more than three parts the first two are
 * read as month and day; with one part it raises IndexError.
 */
export function parse(s: unknown): [number | null, number, number] {
  const parts = pyStrip(pyStr(s)).split("-");
  if (parts.length === 3) return [pyInt(parts[0]!), pyInt(parts[1]!), pyInt(parts[2]!)];
  if (parts.length < 2) {
    pyInt(parts[0]!); // Python reads the first part before it misses the second
    throw new PyError("IndexError", "list index out of range");
  }
  return [null, pyInt(parts[0]!), pyInt(parts[1]!)];
}

function dateOrFeb28(y: number, month: number, day: number): string {
  try {
    return pyDate(y, month, day);
  } catch (e) {
    if (e instanceof PyError && e.pyType === "ValueError") return pyDate(y, 2, 28);
    throw e;
  }
}

/**
 * _next: the next time month/day comes round, today included. A Feb 29 falls on Feb 28 in other
 * years; so does ANY month/day that doesn't exist (13-45, 04-31), because Python catches every
 * ValueError from date(), not just Feb 29's.
 */
export function next(month: number, day: number, today: string): string {
  const [year] = ymd(today);
  let d = today;
  for (const y of [year, year + 1]) {
    d = dateOrFeb28(y, month, day);
    if (d >= today) return d;
  }
  return d;
}

/** _ordinal: 1st, 2nd, 3rd, 4th, 11th, 112th; Python's % keeps -1 as "-1th". */
export function ordinal(n: number): string {
  const m100 = pyMod(n, 100);
  const suf = m100 >= 10 && m100 <= 20 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[pyMod(n, 10)] ?? "th";
  return `${n}${suf}`;
}

const when = (away: number, d: string) => (away === 0 ? "Today" : strftime(d, "%b %-d"));

/** from_people: birthdays and anniversaries from the config within `horizon` days, soonest first. */
export function fromPeople(people: readonly Person[], today: string, horizon = 15): Occasion[] {
  const out: Occasion[] = [];
  for (const p of people) {
    for (const kind of ["birthday", "anniversary"] as const) {
      if (!pyTruthy(pyGet(p, kind))) continue;
      let parsed: [number | null, number, number];
      try {
        parsed = parse(pyItem(p, kind));
      } catch {
        continue; // Python skips anything it can't read
      }
      const [year, m, d] = parsed;
      const nxt = next(m, d, today);
      const away = daysBetween(nxt, today);
      if (away > horizon) continue;
      let detail = "";
      if (year) {
        const n = ymd(nxt)[0] - year;
        detail = kind === "birthday" ? `turns ${n}` : `${ordinal(n)} anniversary`;
      }
      const label = pyGet(p, "anniversary_label");
      const name = kind === "anniversary" && pyTruthy(label) ? label : pyItem(p, "name");
      out.push({ name: name as string, kind, days_away: away, when: when(away, nxt), detail,
        likes: pyGet(p, "likes", ""), relation: pyGet(p, "relation", "") });
    }
  }
  return out.sort((a, b) => a.days_away - b.days_away); // stable, as sorted() is
}

/** A calendar event, as Google Calendar's API gives it. */
export type CalendarEvent = Record<string, unknown>;

/** A value Python calls a str method on: anything else has no such attribute. */
function text(v: unknown, method: string): string {
  if (typeof v !== "string") throw new PyError("AttributeError", `object has no attribute '${method}'`);
  return v;
}

const replaceAll = (s: string, a: string, b: string) => s.split(a).join(b);

/**
 * from_calendar: Google's "Birthdays" calendar events (eventType "birthday", or "birthday" in the
 * title) within `horizon` days. The name is the title less "'s birthday", "’s birthday" and
 * "Birthday" (so "Sam's Birthday" stays "Sam's"). Not sorted.
 */
export function fromCalendar(events: readonly CalendarEvent[], today: string, horizon = 15): Occasion[] {
  const out: Occasion[] = [];
  for (const ev of events) {
    const title = pyStrip(text(pyOr(pyGet(ev, "summary"), ""), "strip"));
    if (pyGet(ev, "eventType") !== "birthday" && !title.toLowerCase().includes("birthday")) continue;
    const start = pyOr(pyGet(ev, "start"), {});
    const day = pyGet(start, "date");
    const raw = pyTruthy(day) ? day : pyOr(pyGet(start, "dateTime"), "");
    if (typeof raw !== "string") throw new PyError("TypeError", "strptime() argument 1 must be str");
    let d: string;
    try {
      d = strptimeYmd(pyTruthy(day) ? raw : Array.from(raw).slice(0, 10).join(""));
    } catch (e) {
      if (e instanceof PyError && e.pyType === "ValueError") continue;
      throw e;
    }
    const away = daysBetween(d, today);
    if (away >= 0 && away <= horizon) {
      const bare = pyStripChars(replaceAll(replaceAll(replaceAll(title, "'s birthday", ""), "’s birthday", ""), "Birthday", ""), " -:");
      out.push({ name: bare || title, kind: "birthday", days_away: away, when: when(away, d), detail: "", likes: "", relation: "" });
    }
  }
  return out;
}

/** merge: all the lists, soonest first, without repeats of the same name (any case), kind and day. */
export function merge(...lists: readonly (readonly Occasion[])[]): Occasion[] {
  const seen = new Set<string>();
  const out: Occasion[] = [];
  for (const o of lists.flat().sort((a, b) => a.days_away - b.days_away)) {
    const key = JSON.stringify([o.name.toLowerCase(), o.kind, o.days_away]);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(o);
    }
  }
  return out;
}
