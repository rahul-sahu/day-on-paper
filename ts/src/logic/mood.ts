// Yesterday's mood, then today's quote: ported from dayonpaper/mood.py. The mood log is a small
// JSON file of {"YYYY-MM-DD": mood}; reading and writing it stay in the three small functions that
// take its path (logMood, logged, yesterday), and the rest is pure.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import BANK from "../../../dayonpaper/data/quotes.json" with { type: "json" };
import { PyError, pyFixed, toordinal } from "../render/py.js";
import { addDays, fromisoformat, pyGet, pyCompare, pyOr, pyStrip, pyTruthy, secondsBetween } from "./py.js";

export const MOODS = ["great", "good", "meh", "tired", "stressed"] as const;

/** ~/.dayonpaper/mood.json, as config.HOME / "mood.json". */
export const LOG = join(homedir(), ".dayonpaper", "mood.json");

/** Today as Python's date.today() gives it: the local calendar day. */
function today(): string {
  const d = new Date();
  return `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** json.dumps(value, indent=1) for the log: ASCII only, as Python escapes the rest. */
function dumps(v: unknown, depth = 0): string {
  const str = (s: string) => JSON.stringify(s).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  if (typeof v === "string") return str(v);
  if (v === null) return "null";
  if (typeof v !== "object") return JSON.stringify(v);
  const pad = " ".repeat(depth + 1), end = " ".repeat(depth);
  if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => pad + dumps(x, depth + 1)).join(",\n")}\n${end}]` : "[]";
  return dumpsEntries(Object.entries(v), depth);
}

function dumpsEntries(entries: [string, unknown][], depth = 0): string {
  const str = (s: string) => dumps(s);
  const pad = " ".repeat(depth + 1), end = " ".repeat(depth);
  return entries.length ? `{\n${entries.map(([k, x]) => `${pad}${str(k)}: ${dumps(x, depth + 1)}`).join(",\n")}\n${end}}` : "{}";
}

/** log_mood: keep `mood` for `day` (today by default) in the log, with the latest 120 days. */
export function logMood(mood: string, day?: string, path = LOG): string {
  const m = pyStrip(mood.toLowerCase());
  if (!(MOODS as readonly string[]).includes(m)) throw new PyError("ValueError", `mood must be one of: ${MOODS.join(", ")}`);
  const d = day ?? today();
  mkdirSync(dirname(path), { recursive: true });
  const data: Record<string, unknown> = existsSync(path) ? JSON.parse(readFileSync(path, "utf-8")) : {};
  // a plain object would put keys like "1" first, so keep the order in a list
  const items: [string, unknown][] = Object.entries(data).filter(([k]) => k !== d);
  items.push([d, m]);
  items.sort(([a], [b]) => pyCompare(a, b));
  writeFileSync(path, dumpsEntries(items.slice(-120)));
  return m;
}

/** logged: the mood logged for `day`, or null when there is none (or no log). */
export function logged(day: string, path = LOG): unknown {
  if (!existsSync(path)) return null;
  return pyGet(JSON.parse(readFileSync(path, "utf-8")), day);
}

/** A calendar event, as Google Calendar's API gives it. */
export type CalendarEvent = Record<string, unknown>;

/**
 * meeting_hours: hours in timed events with someone else that the reader hasn't declined. Times go
 * through datetime.fromisoformat (with "Z" read as "+00:00"); an event that mixes a time with a
 * zone and one without raises TypeError, as in Python.
 */
export function meetingHours(events: readonly CalendarEvent[]): number {
  let total = 0;
  for (const ev of events) {
    const s = pyGet(pyOr(pyGet(ev, "start"), {}), "dateTime");
    const e = pyGet(pyOr(pyGet(ev, "end"), {}), "dateTime");
    const people = pyOr(pyGet(ev, "attendees"), []) as unknown[];
    const others = people.filter((a) => !pyTruthy(pyGet(a, "self")));
    const declined = people.some((a) => pyTruthy(pyGet(a, "self")) && pyGet(a, "responseStatus") === "declined");
    if (pyTruthy(s) && pyTruthy(e) && others.length > 0 && !declined) {
      const read = (t: unknown) => {
        if (typeof t !== "string") throw new PyError("AttributeError", `'${typeof t}' object has no attribute 'replace'`);
        return fromisoformat(t.split("Z").join("+00:00"));
      };
      total += secondsBetween(read(e), read(s)) / 3600;
    }
  }
  return total;
}

export interface Mood { mood: string; because: string }

/**
 * The pure part of yesterday(): what the reader logged for yesterday (null for nothing) wins;
 * else yesterday's calendar decides: 5+ hours of meetings is "tired", 3+ "stressed", under 1
 * "great"; between 1 and 3 hours, and with no calendar, it is "good" with nothing to say why.
 */
export function moodFrom(loggedMood: unknown, yesterdayEvents: readonly CalendarEvent[] | null): Mood {
  if (pyTruthy(loggedMood)) return { mood: loggedMood as string, because: `You said yesterday felt ${loggedMood as string}.` };
  if (yesterdayEvents && yesterdayEvents.length > 0) {
    const h = meetingHours(yesterdayEvents);
    const n = yesterdayEvents.filter((ev) => pyTruthy(pyGet(pyOr(pyGet(ev, "start"), {}), "dateTime"))).length;
    if (h >= 5) return { mood: "tired", because: `For yesterday's ${pyFixed(h, 0)} hours of meetings.` };
    if (h >= 3) return { mood: "stressed", because: `For a ${n}-meeting day yesterday.` };
    if (h < 1) return { mood: "great", because: "Yesterday's calendar was wide open." };
  }
  return { mood: "good", because: "" };
}

/** yesterday: {mood, because} for the day before `day`; `because` is printed under the quote. */
export function yesterday(day: string, yesterdayEvents: readonly CalendarEvent[] | null, path = LOG): Mood {
  return moodFrom(logged(addDays(day, -1), path), yesterdayEvents);
}

export interface Quote { text: string; author: string; work: string }
type Entry = (typeof BANK)[number];

/** quote_for: a quote for how yesterday felt, in the reader's style ("funny", "motivational" or "mix"), by date. */
export function quoteFor(mood: string, day: string, style = "mix"): Quote {
  let bank: readonly Entry[] = BANK;
  if (style === "funny" || style === "motivational") {
    const mine = bank.filter((q) => q.style === style);
    bank = mine.length ? mine : bank;
  }
  const matching = bank.filter((q) => q.mood === mood);
  const pool = matching.length ? matching : bank;
  const q = pool[toordinal(day) % pool.length]!;
  return { text: q.text, author: q.author, work: q.work };
}
