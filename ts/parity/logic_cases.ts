// Inputs for the logic comparison (test/logic.parity.test.ts): hand-picked cases for each
// function, then seeded random ones that lean on Python's habits: leap days, Feb 29 birthdays,
// year ends, text that int() and float() read in odd ways, signed zeros, inf and NaN.
// Floats JSON can't hold are spelled {"nonfinite": "inf"} and -0.0 {"negzero": true}, as
// parity/logic_py.py reads them.

export interface Case { fn: string; args: unknown[] }

const INF = { nonfinite: "inf" }, NINF = { nonfinite: "-inf" }, NAN = { nonfinite: "nan" }, NEG0 = { negzero: true };

export function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!;
  const maybe = (p = 0.5) => next() < p;
  return { next, int, pick, maybe };
}
type R = ReturnType<typeof rng>;

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const EDGE_DAYS = ["2028-02-29", "2027-02-28", "2027-03-01", "2028-02-28", "2028-03-01", "2026-12-31", "2027-01-01",
  "2024-02-29", "2100-02-28", "2100-03-01", "2000-02-29", "2026-12-13", "2026-12-17", "2026-12-18", "0001-01-02",
  "9998-12-31", "9999-06-01", "1999-12-20", "2026-02-14", "2026-12-29"];

function isoDay(r: R): string {
  if (r.maybe(0.3)) return r.pick(EDGE_DAYS);
  const y = r.pick([1900, 1999, 2000, 2024, 2025, 2026, 2027, 2028, 2100, r.int(1901, 2099)]);
  const m = r.int(1, 12);
  const dim = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
  return `${pad(y, 4)}-${pad(m)}-${pad(r.int(1, dim))}`;
}

/** A birthday or anniversary as people really type it, and ways to type it wrong. */
function occasionText(r: R, today: string): unknown {
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  const m = r.maybe(0.6) ? tm : r.pick([1, 2, 3, 12, r.int(1, 12), 0, 13]);
  const d = r.maybe(0.5) ? Math.min(28, td + r.int(-2, 16)) : r.pick([29, 30, 31, 1, r.int(1, 31), 0, 45]);
  const y = r.pick([1990, 2000, 1988, ty, ty + 3, ty - 1, 0, 1, 2016, r.int(1940, 2020)]);
  const sep = r.pick(["-", "-", "-", " - ", "-+"]);
  const md = `${r.maybe() ? pad(m) : m}${sep}${r.maybe() ? pad(d) : d}`;
  const form = r.int(0, 14);
  if (form < 6) return md;
  if (form < 11) return `${r.maybe(0.8) ? pad(y, 4) : y}-${md}`;
  return r.pick([
    "02-29", "1992-02-29", "2-29", " 12-18 ", " 12-18 ", "﻿12-18", "١٢-١٨", "1_2-1_8", "12-_18",
    "1990-12-18-01", "12", "", "-12-18", "12-18-", "a-b", 1218, 12.5, true, null, "1990-12", "+1990-12-18", "1990-12-18\t",
    "12-18 extra", "２０００-０１-０５", "0-0", "  ", "Dec 18",
  ]);
}

function person(r: R, today: string): Record<string, unknown> {
  const p: Record<string, unknown> = { name: r.pick(["Sam", "Ann Lee", "Bo", "sam", "Zoë", "Mum & Dad", "O'Brien"]) };
  if (r.maybe(0.8)) p.birthday = occasionText(r, today);
  if (r.maybe(0.4)) p.anniversary = occasionText(r, today);
  if (r.maybe(0.3)) p.anniversary_label = r.pick(["Ann & Bo", "", null, "Wedding"]);
  if (r.maybe(0.5)) p.likes = r.pick(["gardening, mystery novels", "", "coffee"]);
  if (r.maybe(0.5)) p.relation = r.pick(["sister", "friend", ""]);
  if (r.maybe(0.05)) p.birthday = "";
  return p;
}

function calendarEvent(r: R, today: string): Record<string, unknown> {
  const ev: Record<string, unknown> = {};
  if (r.maybe(0.9)) ev.summary = r.pick(["Sam's birthday", "Ann’s birthday", "Birthday: Bo", "Bo's Birthday", "Team lunch",
    "birthday", "Birthday", "  Kim's birthday  ", "-Lee's birthday-", "BIRTHDAY party", "", null, "Zoë's birthday"]);
  if (r.maybe(0.4)) ev.eventType = r.pick(["birthday", "default", "fromGmail"]);
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const day = (off: number) => {
    const t = new Date(Date.UTC(y, m - 1, d + off));
    return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  };
  const when = day(r.int(-3, 20));
  const start = r.pick([
    { date: when }, { date: when }, { dateTime: `${when}T10:00:00-08:00` }, { dateTime: `${when}T00:00:00Z` },
    { date: when.replace(/-0/g, "-") }, { date: `${when} ` }, { date: "2026-02-30" }, { date: "bad" }, { date: "" },
    { dateTime: "" }, {}, null, { date: "", dateTime: `${when}T09:00` }, { date: when.replace(/-(\d\d)$/, "- $1".replace(" 0", " ")) },
    { date: "٢٠٢٦-12-15" }, { date: "2026-1-5" }, { date: "0000-01-01" },
  ]);
  if (start !== undefined) ev.start = start;
  return ev;
}

function quoteNum(r: R): unknown {
  return r.pick([0, NEG0, 1, -1, 0.125, 2.675, 1.005, 99.995, 1234567.891, 1e22, 5e-324, 210, 209.995, 260, 260.004,
    INF, NINF, NAN, -3.5, 0.5, 2.5, r.int(-50000, 50000) / 100, r.int(1, 99999) / 1000]);
}

function pct(r: R): unknown {
  return r.pick([0, NEG0, 5, -5, 4.95, 4.949, 5.05, -5.05, 0.05, -0.05, 0.25, 0.35, 100, -100, 12.345, INF, NINF, NAN,
    r.int(-2000, 2000) / 100, r.int(-200, 200) / 10]);
}

function rule(r: R): unknown {
  return r.pick([5, 30, 0, null, -1, 2.5, 0.0001, 1e-5, 0.00001234, 1234567, 1e20, 123456.5, 1234565, 0.1, NAN, INF, 33.33333333, 100]);
}

const SYMBOLS = ["AMZN", "aapl", "MSFT", "Goog", "BRK.B", "amzn", "ß"];

function financeCase(r: R): unknown[] {
  const quotes = Array.from({ length: r.int(0, 5) }, () => ({ symbol: r.pick(SYMBOLS), price: quoteNum(r), change_pct: pct(r) }));
  const stocks = Array.from({ length: r.int(0, 4) }, () => {
    const s: Record<string, unknown> = { symbol: r.pick(SYMBOLS) };
    if (r.maybe(0.7)) s.shares = r.pick([10, 0, null, 2.5, -3, 1000, 0.1, 3]);
    if (r.maybe(0.5)) s.buy_below = r.pick([210, 0, null, 1, 99.995, 1e22, 0.125, -1]);
    if (r.maybe(0.5)) s.sell_above = r.pick([260, 0, null, 1, 0.5, 1234567.891, -2]);
    return s;
  });
  const rules: Record<string, unknown> = {};
  if (r.maybe(0.8)) rules.big_move_pct = rule(r);
  if (r.maybe(0.8)) rules.max_weight_pct = rule(r);
  return [quotes, stocks, rules];
}

/** A time as Google Calendar sends it, and as other tools and people do. */
function dateTime(r: R, day: string): unknown {
  const h = pad(r.int(0, 23)), mi = pad(r.pick([0, 15, 30, 45, r.int(0, 59)]));
  const compact = day.replace(/-/g, "");
  return r.pick([
    `${day}T${h}:${mi}:00Z`, `${day}T${h}:${mi}:00-08:00`, `${day}T${h}:${mi}:00+05:30`, `${day}T${h}:${mi}:00`,
    `${day}T${h}:${mi}`, `${day}T${h}`, `${day} ${h}:${mi}:00.250Z`, `${day}T${h}${mi}00Z`, `${compact}T${h}${mi}`,
    `${day}T${h}:${mi}:00.1234567+01:00`, `${day}T${h}:${mi}:00,5Z`, `${day}`, `${day}T24:00:00`, `${day}T${h}:${mi}:60`,
    `${day}T${h}:${mi}+24:00`, `${day}T${h}:${mi}+23:59`, `${day}T${h}:${mi}+05`, `${day}T${h}:${mi}+0530`,
    `${day}T${h}:${mi}+05:30:15.5`, `${day}x${h}:${mi}`, `${day}T9:00`, `2026-W50-1T${h}:${mi}`, `2026W501T${h}`,
    `2026-W53-1`, `2026-W5`, `${day}T${h}:${mi}Z`, `${day}T${h}:${mi}:00-00:00`, `${day}T${h}:${mi}:00+00:00:00`,
    `${day}Z`, `${day}T`, `${day} `, `${day}T${h}:${mi}:00x`, `${compact}`, `${compact}T`, "not a time", "", `${day}T${h}:${mi}:00ZZ`, `${day}T${h}.5`, `${day}T${h}:${mi}:00+5:30`, `${day}Ｔ${h}:${mi}`,
    `${day}T${h}:${mi}:00.`, `${day}T${h}:${mi}:00.١٢`, `${day}T${h}:${mi}:00-`, `${day}T${h}:${mi}-08`, `${day}T${h}:${mi}:00 `,
    `2026-02-30T10:00`, `2026-13-01T10:00`, `${day}T${h}:${mi}+99:00`, `${day}T${h}:${mi}+01:99`,
  ]);
}

function meetingEvent(r: R, day: string, naiveOnly = false): Record<string, unknown> {
  const ev: Record<string, unknown> = {};
  if (naiveOnly) {
    // a meeting of a quarter hour to three hours, in a time zone, so the hour totals land on every threshold
    const start = r.int(6 * 4, 20 * 4), end = start + r.int(1, 12);
    const at = (q: number) => `${day}T${pad(Math.floor(q / 4))}:${pad((q % 4) * 15)}:00`;
    const zone = r.pick(["Z", "-08:00", "+05:30"]);
    if (r.maybe(0.95)) ev.start = { dateTime: at(start) + zone };
    if (r.maybe(0.95)) ev.end = { dateTime: at(end) + zone };
  } else {
    if (r.maybe(0.9)) ev.start = r.maybe(0.85) ? { dateTime: dateTime(r, day) } : r.pick([{ date: day }, {}, null]);
    if (r.maybe(0.9)) ev.end = r.maybe(0.85) ? { dateTime: dateTime(r, day) } : r.pick([{ date: day }, {}, null]);
  }
  if (r.maybe(0.8)) {
    ev.attendees = Array.from({ length: r.int(0, 4) }, () => {
      const a: Record<string, unknown> = { email: "x@example.com" };
      if (r.maybe(0.3)) a.self = r.pick([true, false, null]);
      if (r.maybe(0.4)) a.responseStatus = r.pick(["accepted", "declined", "tentative", "needsAction"]);
      return a;
    });
  }
  return ev;
}

const WORDS = ["kettle", "morning", "the", "inbox", "can", "wait", "a", "while", "steam", "fogs", "window", "little", "free",
  "eye", "made", "wanted", "faded", "houses", "buzzes", "watches", "wishes", "rhythm", "queue", "fire", "rye", "baked",
  "tried", "goes", "don't", "'tis", "o'clock", "''", "café", "naïve", "e", "be", "the's", "mrs", "y", "yes", "eyes",
  "smile", "apple", "tree", "agreed", "aye", "cheese", "ICE", "Rose's", "boxes", "dazed", "fished", "TED", "bed", "led"];

function line(r: R): string {
  const n = r.int(0, 9);
  return Array.from({ length: n }, () => r.pick(WORDS) + r.pick(["", "", "", ",", ".", "!", " —", "'", "-"])).join(r.pick([" ", " ", "  ", "\t"]));
}

function capText(r: R): unknown {
  if (r.maybe(0.1)) return r.pick([null, "", "   ", "one", "a,  b; c:", "x y z\u0085w", "﻿a b"]);
  return Array.from({ length: r.int(0, 30) }, () => r.pick(["word", "two,", "three;", "four:", "five.", "six,;:", "é", "…"]))
    .join(r.pick([" ", " ", "\n", "  "]));
}

function yahooPayload(r: R): unknown {
  const meta: Record<string, unknown> = {};
  const num = () => r.pick([210.5, 0, 100, 99.995, "212.25", " 1_000.5 ", "nan", "-inf", "Infinity", "1e3", "abc", "", null, true, false,
    NAN, INF, NEG0, 0.125, 2.675, "١٢٣", 1e-7, -5, "0", [], 7]);
  if (r.maybe(0.95)) meta.regularMarketPrice = num();
  if (r.maybe(0.7)) meta.chartPreviousClose = num();
  if (r.maybe(0.5)) meta.previousClose = num();
  if (r.maybe(0.03)) return r.pick([{}, { chart: null }, { chart: { result: [] } }, { chart: { result: null } }, { chart: { result: "x" } },
    { chart: { result: [{}] } }, { chart: { result: [[]] } }, { chart: { result: { 0: { meta } } } }, []]);
  return { chart: { result: [{ meta, timestamp: [1] }] } };
}

const PUZZLE_WORDS = ["Gravity", "astronaut", "rocket", "Café", "x", "moon-walk", "SPACE", "space", "orbit", "planetarium",
  "extraordinary", "ab", "Zoë", "naïve", "straße", "ﬁsh", "Ünïcödé", "123", "o'clock", "nebula", "comet", "galaxies",
  "photosynthesis", "Ελλάδα", "日本語の", "telescope", "", "  ", "ÆON"];

function puzzleWords(r: R): unknown {
  if (r.maybe(0.1)) return r.pick([null, []]);
  return Array.from({ length: r.int(0, 16) }, () => r.pick(PUZZLE_WORDS));
}

const MOOD_LOG = (r: R, day: string): string | null => {
  if (r.maybe(0.25)) return null;
  const y = (() => { const [a, b, c] = day.split("-").map(Number) as [number, number, number]; const t = new Date(Date.UTC(a, b - 1, c - 1)); return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; })();
  const o: Record<string, string> = {};
  if (r.maybe(0.6)) o[y] = r.pick(["tired", "great", "", "meh", "stressed", "Grumpy", "good"]);
  if (r.maybe(0.5)) o[day] = "good";
  if (r.maybe(0.3)) o["2020-01-01"] = "meh";
  return JSON.stringify(o, null, 1);
};

function bigLog(r: R): string {
  const o: Record<string, string> = {};
  const n = r.int(100, 130);
  for (let i = 0; i < n; i++) o[`2026-${pad(r.int(1, 12))}-${pad(r.int(1, 28))}`] = r.pick(["good", "meh", "tired"]);
  if (r.maybe(0.3)) o["2026-05-05"] = "café 😀\u007f";
  return JSON.stringify(o);
}

/** Every case, hand-picked first, then `perFn` random ones for each function. */
export function logicCases(perFn = 300, seed = 2026): Case[] {
  const r = rng(seed);
  const out: Case[] = [];
  const add = (fn: string, ...args: unknown[]) => out.push({ fn, args });

  // ---- hand-picked
  for (const s of ["1990-12-18", "12-18", "02-29", " 12-18 ", "1990-12-18-01", "12", "", "1_2-1_8", "١٢-١٨", "﻿12-18", 1218, 12.5, null, true])
    add("occasions._parse", s);
  for (const [m, d, t] of [[2, 29, "2027-01-10"], [2, 29, "2028-01-10"], [2, 29, "2028-02-29"], [2, 29, "2027-03-01"], [12, 18, "2026-12-19"],
    [13, 45, "2026-06-01"], [4, 31, "2026-04-15"], [1, 1, "2026-12-31"], [0, 0, "2026-01-01"], [6, 1, "9999-06-01"], [5, 1, "9999-06-01"]] as const)
    add("occasions._next", m, d, t);
  for (const n of [0, 1, 2, 3, 4, 10, 11, 12, 13, 20, 21, 22, 23, 100, 101, 111, 112, 113, 120, 121, -1, -11, -12, -21, -101]) add("occasions._ordinal", n);
  add("occasions.from_people", [{ name: "Leap", birthday: "1992-02-29" }], "2027-02-27");
  add("occasions.from_people", [{ name: "Leap", birthday: "02-29" }], "2028-02-29", 0);
  add("occasions.from_people", [{ name: "Ann", anniversary: "2016-12-20", anniversary_label: "Ann & Bo" }, { name: "Bo", birthday: "1990-12-13" }], "2026-12-13");
  add("occasions.from_people", [{ name: "Late", birthday: "13-45" }, { name: "April", birthday: "04-31" }], "2027-02-20");
  add("occasions.from_people", [{ name: "Future", birthday: "2030-12-20", anniversary: "2030-12-20" }], "2026-12-13");
  add("occasions.from_people", [{ name: "NewYear", birthday: "01-02" }, { name: "Eve", birthday: "12-31" }], "2026-12-31");
  add("occasions.from_people", [{ birthday: "12-14" }], "2026-12-13");
  add("occasions.from_people", [], "2026-12-13");
  add("occasions.from_calendar", [{ summary: "Sam's birthday", start: { date: "2026-12-15" } }, { summary: "Bo's Birthday", eventType: "birthday", start: { dateTime: "2026-12-14T00:00:00Z" } }], "2026-12-13");
  add("occasions.from_calendar", [{ summary: "Birthday", start: { date: "2026-12-13" } }, { summary: "x", eventType: "birthday", start: { date: "2026-1-5" } }], "2025-12-31");
  add("occasions.from_calendar", [], "2026-12-13");
  add("occasions.merge");
  add("occasions.merge", [], []);
  add("finance.evaluate", [{ symbol: "AMZN", price: 205.5, change_pct: -5.2 }], [{ symbol: "amzn", shares: 10, buy_below: 210, sell_above: 260 }], { big_move_pct: 5, max_weight_pct: 30 });
  add("finance.evaluate", [{ symbol: "A", price: 1, change_pct: 0 }], [], { big_move_pct: -1 });
  add("finance.evaluate", [{ symbol: "A", price: 10, change_pct: 1 }, { symbol: "B", price: 10, change_pct: 1 }, { symbol: "a", price: 30, change_pct: 1 }], [{ symbol: "A", shares: 1 }, { symbol: "B", shares: 1 }], { max_weight_pct: 50 });
  add("finance.evaluate", [], [], {});
  add("finance.evaluate", [{ symbol: "A", price: NAN, change_pct: NAN }], [{ symbol: "A", shares: 1, buy_below: 5, sell_above: 1 }], { big_move_pct: 5, max_weight_pct: 1 });
  add("finance.evaluate", [{ symbol: "A", price: 1234565, change_pct: 1234565 }], [{ symbol: "A", shares: 1 }], { big_move_pct: 1234565, max_weight_pct: 0.00001234 });
  add("mood.meeting_hours", []);
  add("mood.meeting_hours", [{ start: { dateTime: "2026-12-12T09:00:00Z" }, end: { dateTime: "2026-12-12T10:30:00Z" }, attendees: [{ email: "a" }] }]);
  add("mood.meeting_hours", [{ start: { dateTime: "2026-12-12T09:00:00-08:00" }, end: { dateTime: "2026-12-12T18:00:00Z" }, attendees: [{ email: "a" }, { self: true, responseStatus: "declined" }] }]);
  add("mood.meeting_hours", [{ start: { dateTime: "2026-12-12T09:00:00" }, end: { dateTime: "2026-12-12T10:00:00Z" }, attendees: [{ email: "a" }] }]);
  add("mood.meeting_hours", [{ start: { dateTime: "0001-01-01T00:00" }, end: { dateTime: "9999-12-31T23:59:59.999999" }, attendees: [{}] }]);
  add("mood.yesterday", "2027-01-01", null, JSON.stringify({ "2026-12-31": "stressed" }));
  add("mood.yesterday", "2028-03-01", null, JSON.stringify({ "2028-02-29": "great" }));
  add("mood.yesterday", "2026-12-13", [], null);
  add("mood.yesterday", "0001-01-01", [], null);
  add("mood.log_mood", " Tired ", "2026-12-13", null);
  add("mood.log_mood", "sleepy", "2026-12-13", null);
  add("mood.log_mood", "GREAT", "2026-12-13", JSON.stringify({ "2026-12-13": "meh", "2026-12-01": "good" }));
  for (const m of ["great", "good", "meh", "tired", "stressed", "unknown"]) for (const st of ["funny", "motivational", "mix", "other"]) add("mood.quote_for", m, "2026-12-13", st);
  add("mood.quote_for", "good", "2026-12-13");
  add("quotes.parse_yahoo", "amzn", { chart: { result: [{ meta: { regularMarketPrice: 210.123, chartPreviousClose: 200 } }] } });
  add("quotes.parse_yahoo", "x", { chart: { result: [{ meta: { regularMarketPrice: 5, chartPreviousClose: 0, previousClose: 0 } }] } });
  add("quotes.parse_yahoo", "x", { chart: { result: [] } });
  for (const l of ["Kettle starts to sing", "the inbox can wait a while", "steam fogs the window", "", "''", "rhythm", "the little houses buzzes"]) add("writer.syllables", l);
  add("writer.is_haiku", ["Kettle starts to sing", "the inbox can wait a while", "steam fogs the window"]);
  add("writer.is_haiku", ["a", "b"]);
  add("writer.is_haiku", []);
  add("writer._cap", "one two three", 2);
  add("writer._cap", null, 3);
  add("writer._cap", "a, b, c,", 2);
  add("writer._cap", "a b c d", -1);
  add("writer._cap", "a b c d", 0);
  for (const d of ["2026-12-13", "2026-12-14", "2028-02-29", "0001-01-01", "9999-12-31"]) {
    add("puzzles.daily_seed", d); add("puzzles.riddle", d); add("puzzles.chess_puzzle", d);
  }
  add("puzzles.chess_puzzle", "2026-12-13", 3);
  add("puzzles.chess_puzzle", "2026-12-13", 1);
  add("puzzles._clean", ["Gravity", "astronaut", "Café", "moon-walk", "SPACE", "space", "straße", "ﬁsh", "ab", "extraordinary1", "日本語の"]);
  add("puzzles.word_candidates", null);
  add("puzzles.word_candidates", ["only", "two"]);
  add("puzzles.word_candidates", ["photosynthesis", "planetarium"]);
  for (const prefs of [null, [], ["chess", "chess"], ["sudoku"], ["nope"], ["wordsearch", "riddle", "chess"], ["riddle", "nope", "sudoku"]])
    add("puzzles.todays_puzzles", "2026-12-13", prefs, ["Gravity", "rocket"], "builtin");
  add("puzzles.todays_puzzles", "2026-12-14", null, null, "lichess");
  add("puzzles.stored", [{ kind: "chess", title: "Chess", svg: "<svg/>", fen: "x", orientation: "white" }, { kind: "riddle", prompt: "p" }]);
  add("puzzles.has_format_2");

  // ---- random
  for (let i = 0; i < perFn; i++) {
    const today = isoDay(r);
    const o = occasionText(r, today);
    add("occasions._parse", o);
    add("occasions._next", r.pick([2, 2, 12, 1, r.int(1, 12), 0, 13, -1]), r.pick([29, 28, 30, 31, 1, r.int(1, 31), 0, 32]), today);
    add("occasions._ordinal", r.int(-250, 250));
    const people = Array.from({ length: r.int(0, 5) }, () => person(r, today));
    const horizon = r.pick([undefined, undefined, 0, 1, 15, 30, -1, 400]);
    add("occasions.from_people", people, today, ...(horizon === undefined ? [] : [horizon]));
    const events = Array.from({ length: r.int(0, 5) }, () => calendarEvent(r, today));
    add("occasions.from_calendar", events, today, ...(horizon === undefined ? [] : [horizon]));
    add("occasions.merge", ...Array.from({ length: r.int(0, 3) }, () => Array.from({ length: r.int(0, 4) }, () => ({
      name: r.pick(["Sam", "sam", "SAM", "Ann", "Zoë", "ZOË", "İz", "straße", "STRASSE"]), kind: r.pick(["birthday", "anniversary"]),
      days_away: r.int(0, 4), when: "x", detail: "", likes: r.pick(["", "tea"]), relation: "",
    }))));
    add("finance.evaluate", ...financeCase(r));
    const day = isoDay(r);
    const meetings = Array.from({ length: r.int(0, 4) }, () => meetingEvent(r, day));
    add("mood.meeting_hours", meetings);
    // a calendar that parses, so the hour thresholds are exercised
    const clean = Array.from({ length: r.int(0, 4) }, () => meetingEvent(r, day, true));
    add("mood.yesterday", day, r.maybe(0.15) ? null : clean, MOOD_LOG(r, day));
    add("mood.logged", day, MOOD_LOG(r, day));
    add("mood.log_mood", r.pick(["great", "good", "meh", "tired", "stressed", " Meh\n", "STRESSED", "happy", "", " good "]), day,
      r.pick([null, MOOD_LOG(r, day), bigLog(r)]));
    add("mood.quote_for", r.pick(["great", "good", "meh", "tired", "stressed", "angry", ""]), day, ...(r.maybe(0.2) ? [] : [r.pick(["funny", "motivational", "mix", "silly"])]));
    add("quotes.parse_yahoo", r.pick(SYMBOLS), yahooPayload(r));
    add("writer.syllables", line(r));
    add("writer.is_haiku", Array.from({ length: r.pick([3, 3, 3, 2, 4, 0]) }, () => line(r)));
    add("writer._cap", capText(r), r.pick([0, 1, 4, 10, 14, 25, 35, -2]));
    {
      add("puzzles.daily_seed", day);
      add("puzzles.riddle", day);
      add("puzzles.chess_puzzle", day, ...(r.maybe(0.7) ? [] : [r.pick([1, 2, null, 3])]));
      add("puzzles._clean", puzzleWords(r) ?? []);
      add("puzzles.word_candidates", puzzleWords(r));
      add("puzzles.stored", Array.from({ length: r.int(0, 2) }, () => r.pick([
        { kind: "chess", title: "Chess", svg: "<svg/>", prompt: "p", answer: "a", source: "", fen: "8/8/8/8/8/8/8/K6k w - - 0 1", orientation: "white" },
        { kind: "riddle", title: "Riddle", prompt: "q", answer: "a" }, { kind: "sudoku", grid: [[0]], answer_grid: [[1]], answer: "" },
        { svg: "<svg/>" }, {},
      ])));
    }
  }
  // every bank position's printed answer
  return out;
}

/** Random days for the puzzle choices: the generators make grids, so fewer of these. */
export function puzzleChoiceCases(n = 60, seed = 7): Case[] {
  const r = rng(seed);
  const kinds = ["chess", "riddle", "sudoku", "wordsearch", "nope"];
  return Array.from({ length: n }, () => ({
    fn: "puzzles.todays_puzzles",
    args: [isoDay(r), r.maybe(0.2) ? null : Array.from({ length: r.int(0, 3) }, () => r.pick(kinds)), puzzleWords(r), r.pick(["builtin", "lichess"])],
  }));
}
