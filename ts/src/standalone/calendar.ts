// The calendar layer for standalone runs: ported from dayonpaper/calendar_mcp.py.
//
// ARCHITECTURE.md's rule is that each outside source sits behind its own small layer, so the rest
// of Day on Paper never depends on how one provider works. The runner and `dayonpaper doctor` talk
// to a CalendarSource (day, events, status), and today there is one source, Google Calendar read
// through the @cocal/google-calendar-mcp server, as in Python. A later source (an ICS file, or the
// planned local calendar API) only has to implement the same three calls.
//
// What the layer hands back is still Google's own event shape, because that is what
// build_schedule, occasions.from_calendar and mood.meeting_hours read in Python and in this port.
// ARCHITECTURE.md's "plain record" is the next step for both; a new source would map its events to
// Google's shape until then.
//
// Only the read-only `list-events` tool is enabled on the server, so nothing here can create, move
// or delete anything on the reader's calendar.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { addDays, fromisoformat, fromordinal, pyGet, pyItem, pyOr, pyStrip, pyTruthy, ymd, type PyDateTime } from "../logic/py.js";
import { PyError, pyStr, toordinal } from "../render/py.js";
import { expanduser, jsonLoads } from "../core/py.js";
import { which } from "../core/which.js";
import { callTool } from "./mcpclient.js";
import { cmd } from "../core/command.js";

/** A calendar event, in Google Calendar's own shape (summary, start.dateTime, attendees, ...). */
export type CalendarEvent = Record<string, unknown>;

/** One line of `dayonpaper doctor`: what was checked, whether it is fine, and how to fix it. */
export interface Check { good: boolean; msg: string; fix: string }

export interface CalendarSource {
  /** Timed and all-day events for one day ("YYYY-MM-DD"), in the reader's time zone. */
  day(date: string, tz: string): Promise<CalendarEvent[]>;
  /** Events from `start` to `end` (both days included); "birthday" asks for contacts' birthdays. */
  events(start: string, end: string, tz: string, kind?: "event" | "birthday"): Promise<CalendarEvent[]>;
  /** Whether the source is set up and signed in, as doctor's lines. */
  status(): Check[];
}

/** The settings in config.toml's [calendar] section. */
export type CalendarConfig = Record<string, unknown>;

/** Google's calendar of contacts' birthdays. */
export const BIRTHDAYS_CALENDAR = "addressbook#contacts@group.v.calendar.google.com";

/** str(Path(p)): repeated and trailing slashes and "." parts go, as pathlib writes a path. */
export function pathStr(p: string): string {
  if (!p) return ".";
  const lead = p.startsWith("//") && !p.startsWith("///") ? "//" : p.startsWith("/") ? "/" : "";
  const parts = p.split("/").filter((x) => x && x !== ".");
  return lead + parts.join("/") || (lead ? lead : ".");
}

/**
 * list_events: the events of `days` days from `day` through the calendar MCP server, one call.
 * Starts `command args` (npx -y @cocal/google-calendar-mcp) with the reader's environment plus the
 * OAuth file and ENABLED_TOOLS=list-events, as Python does.
 */
export async function listEvents(cal: CalendarConfig, day: string, tz: string, days = 1, calendars?: string[] | null): Promise<CalendarEvent[]> {
  const env: Record<string, string | undefined> = { ...process.env };
  if (pyTruthy(pyGet(cal, "credentials"))) env.GOOGLE_OAUTH_CREDENTIALS = pathStr(expanduser(pyStr(pyItem(cal, "credentials"))));
  env.ENABLED_TOOLS = "list-events";
  const command = pyGet(cal, "command", "npx") as string;
  const args = pyGet(cal, "args", ["-y", "@cocal/google-calendar-mcp"]) as string[];
  const res = await callTool(command, args, env, "list-events", {
    calendarId: calendars && calendars.length ? calendars : pyGet(cal, "calendars", ["primary"]),
    timeMin: `${day}T00:00:00`,
    timeMax: `${addDays(day, days - 1)}T23:59:59`,
    timeZone: tz,
  }, { timeout: 60 });
  if (res.isError) throw new PyError("RuntimeError", Array.from(res.text).slice(0, 300).join(""));
  return pyGet(jsonLoads(res.text), "events", []) as CalendarEvent[];
}

/** Google Calendar through @cocal/google-calendar-mcp (npx), as Python's calendar_mcp.py. */
export class GoogleCalendar implements CalendarSource {
  constructor(readonly cal: CalendarConfig) {}

  day(date: string, tz: string) {
    return listEvents(this.cal, date, tz);
  }

  events(start: string, end: string, tz: string, kind: "event" | "birthday" = "event") {
    const days = toordinal(end) - toordinal(start) + 1;
    return listEvents(this.cal, start, tz, days, kind === "birthday" ? [BIRTHDAYS_CALENDAR] : null);
  }

  status(): Check[] {
    const command = pyGet(this.cal, "command", "npx") as string;
    const cred = expanduser(pyStr(pyGet(this.cal, "credentials", "")));
    const tok = process.env.GOOGLE_CALENDAR_MCP_TOKEN_PATH ??
      join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "google-calendar-mcp", "tokens.json");
    return [
      { good: !!which(command), msg: `${command} is installed`, fix: "brew install node" },
      { good: existsSync(pathStr(cred)), msg: `Google OAuth credentials at ${pathStr(cred)}`,
        fix: "Create a Desktop OAuth client in Google Cloud (Calendar API enabled), download the JSON to this path" },
      { good: existsSync(pathStr(tok)), msg: "signed in to Google Calendar", fix: cmd("calendar-auth") },
    ];
  }
}

/**
 * The reader's calendar source. Python has only Google's; a `source` key in [calendar] is where a
 * second one would be picked, and until there is one every setting means Google.
 */
export function calendarSource(cal: CalendarConfig): CalendarSource {
  return new GoogleCalendar(cal);
}

// ---- pick what matters (in code) -----------------------------------------------------------------

const US_MIN = 60_000_000n;
const US_DAY = 86_400_000_000n;
const EPOCH = 719_163n; // date(1970, 1, 1).toordinal()

/** ZoneInfo(tz), or ZoneInfoNotFoundError as Python raises it. */
function zoneFormat(tz: string): Intl.DateTimeFormat {
  try {
    if (!tz || tz !== pyStrip(tz)) throw new RangeError();
    return new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric", era: "short" });
  } catch {
    const e = new Error(`'No time zone found with key ${tz}'`);
    e.name = "ZoneInfoNotFoundError";
    throw e;
  }
}

/** The wall time in the zone (microseconds since 0001-01-01) of a UTC instant. */
function wallOf(utcUs: bigint, zone: Intl.DateTimeFormat): bigint {
  const sinceEpoch = utcUs - EPOCH * US_DAY;
  let secs = sinceEpoch / 1_000_000n;
  if (sinceEpoch < 0n && sinceEpoch % 1_000_000n !== 0n) secs -= 1n; // floor
  const secMs = Number(secs) * 1000;
  const p = Object.fromEntries(zone.formatToParts(new Date(secMs)).map((x) => [x.type, x.value]));
  const year = p.era === "BC" || p.era === "B" ? 1 - Number(p.year) : Number(p.year);
  const d = new Date(0);
  d.setUTCFullYear(year, Number(p.month) - 1, Number(p.day));
  d.setUTCHours(Number(p.hour), Number(p.minute), Number(p.second), 0);
  const offsetMs = d.getTime() - secMs;
  return utcUs + BigInt(offsetMs) * 1000n;
}

/** The UTC instant of a wall time in this computer's own zone (what astimezone() assumes of a naive time). */
function localToUtc(wall: bigint): bigint {
  const dayNo = wall / US_DAY;
  const rest = wall % US_DAY;
  const [y, m, d] = ymd(fromordinal(Number(dayNo)));
  const secs = Number(rest / 1_000_000n);
  const t = new Date(2000, 0, 1);
  t.setFullYear(y, m - 1, d);
  t.setHours(Math.floor(secs / 3600), Math.floor(secs / 60) % 60, secs % 60, 0);
  return (BigInt(t.getTime()) + EPOCH * US_DAY / 1000n) * 1000n + (rest % 1_000_000n);
}

/** datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(zone), as a wall time in the zone. */
function inZone(s: unknown, zone: Intl.DateTimeFormat): bigint {
  if (typeof s !== "string") throw new PyError("AttributeError", `'${typeof s === "number" ? "int" : "dict"}' object has no attribute 'replace'`);
  const dt: PyDateTime = fromisoformat(s.split("Z").join("+00:00"));
  const utc = dt.offset === null ? localToUtc(dt.us) : dt.us - dt.offset;
  return wallOf(utc, zone);
}

const hhmm = (wall: bigint) => {
  const mins = Number((wall % US_DAY) / US_MIN);
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
};

function selfDeclined(ev: CalendarEvent): boolean {
  return (pyOr(pyGet(ev, "attendees"), []) as unknown[]).some((a) => pyTruthy(pyGet(a, "self")) && pyGet(a, "responseStatus") === "declined");
}

function domain(email: string): string {
  return email.includes("@") ? email.split("@").at(-1)!.toLowerCase() : "";
}

/** A meeting as build_schedule gives it to the writer. */
export interface Planned {
  id: unknown; start: string; end: string; title: string; with: unknown[];
  description: string; location: unknown; score: number; important: boolean;
}

/**
 * build_schedule: every timed event for the day view, and the all-day titles. Code, not the model,
 * marks up to `maxImportant` as important: a real meeting with people, more for people from other
 * companies, an agenda and a one-off. `day` is the paper's date: events that started before it show
 * from 00:00, events that run past it end at 23:59, and events entirely outside it are dropped.
 * With no day, each event's own start day counts as the paper's day.
 *
 * Times are compared as wall times in the reader's zone, as Python compares two datetimes that share
 * one ZoneInfo.
 */
export function buildSchedule(events: readonly CalendarEvent[], tz: string, skipKeywords: readonly string[],
  maxImportant = 3, day: string | null = null): [Planned[], string[]] {
  const zone = zoneFormat(tz);
  const dayStart = day ? BigInt(toordinal(day)) * US_DAY : null;
  const skip = skipKeywords.map((k) => k.toLowerCase());
  const schedule: Planned[] = [];
  const allDay: string[] = [];
  for (const ev of events) {
    const summary = pyOr(pyGet(ev, "summary"), "(untitled)");
    if (typeof summary !== "string") throw new PyError("AttributeError", `object has no attribute 'strip'`);
    const title = pyStrip(summary);
    if (pyGet(ev, "status") === "cancelled" || selfDeclined(ev) || pyGet(ev, "eventType") === "birthday") continue;
    const start = pyGet(pyOr(pyGet(ev, "start"), {}), "dateTime");
    const end = pyGet(pyOr(pyGet(ev, "end"), {}), "dateTime");
    if (!pyTruthy(start)) {
      allDay.push(title);
      continue;
    }
    const s = inZone(start, zone);
    const e = pyTruthy(end) ? inZone(end, zone) : s + 30n * US_MIN;
    const lo = dayStart ?? (s / US_DAY) * US_DAY;
    const hi = lo + US_DAY;
    if (e <= lo || s >= hi) continue;
    const shownStart = s < lo ? "00:00" : hhmm(s);
    const shownEnd = e >= hi ? "23:59" : hhmm(e);
    const attendees = pyOr(pyGet(ev, "attendees"), []) as unknown[];
    const people = attendees.filter((a) => !pyTruthy(pyGet(a, "self")) && !pyTruthy(pyGet(a, "resource")));
    const meAttendee = attendees.find((a) => pyTruthy(pyGet(a, "self")));
    const me = meAttendee === undefined ? "" : (pyGet(meAttendee, "email", "") as string);
    const external = people.filter((a) => !["", domain(me)].includes(domain(pyGet(a, "email", "") as string))).length;
    const routine = skip.some((k) => title.toLowerCase().includes(k));
    const description = pyGet(ev, "description");
    const score = people.length + 3 * external + (pyTruthy(description) ? 2 : 0) + (pyTruthy(pyGet(ev, "recurringEventId")) ? 0 : 1);
    schedule.push({
      id: pyGet(ev, "id", ""), start: shownStart, end: shownEnd, title,
      with: people.map((a) => {
        const name = pyGet(a, "displayName");
        return pyTruthy(name) ? name : (pyGet(a, "email", "") as string).split("@")[0];
      }).slice(0, 4),
      description: Array.from((pyOr(description, "") as string)).slice(0, 800).join(""),
      location: pyOr(pyGet(ev, "location"), ""),
      score: routine || people.length === 0 ? -99 : score, important: false,
    });
  }
  const ranked = schedule.map((x, i) => [x, i] as const).sort(([a, i], [b, j]) => b.score - a.score || i - j).map(([x]) => x);
  for (const x of ranked.slice(0, maxImportant)) if (x.score >= 2) x.important = true;
  const byStart = schedule.map((x, i) => [x, i] as const)
    .sort(([a, i], [b, j]) => (a.start < b.start ? -1 : a.start > b.start ? 1 : i - j)).map(([x]) => x);
  return [byStart, allDay];
}

/** datetime.now(ZoneInfo(tz)).date(): today in the reader's zone. */
export function todayIn(tz: string, now: Date): string {
  const wall = wallOf(BigInt(now.getTime()) * 1000n + EPOCH * US_DAY, zoneFormat(tz));
  return fromordinal(Number(wall / US_DAY));
}

/** For tests: the wall time helpers, so their edges can be checked. */
export const _time = { wallOf, localToUtc, zoneFormat, hhmm, dayOrdinal: (d: string) => BigInt(toordinal(d)) * US_DAY };
