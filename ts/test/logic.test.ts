// The plain logic, by hand, where no Python is needed (test/logic.parity.test.ts compares each
// function with Python on thousands of cases). Each case here is one of Python's habits or quirks
// that the port keeps on purpose.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { evaluate } from "../src/logic/finance.js";
import { logMood, logged, meetingHours, moodFrom, quoteFor, yesterday } from "../src/logic/mood.js";
import { fromCalendar, fromPeople, merge, next, ordinal, parse } from "../src/logic/occasions.js";
import { addDays, fromisoformat, fromordinal, pyFloatOf, pyG, pyInt, pyStrip, secondsBetween, strptimeYmd } from "../src/logic/py.js";
import { parseYahoo } from "../src/logic/quotes.js";
import { cap, isHaiku, syllables } from "../src/logic/writer.js";
import { PyError, toordinal } from "../src/render/py.js";

const raises = (f: () => unknown) => { try { f(); } catch (e) { return e instanceof PyError ? e.pyType : String(e); } return "nothing"; };

describe("Python habits", () => {
  it("format(x, 'g')", () => {
    expect([5, 2.5, 0, -0, 30, 1e20, 1234567, 1234565, 123456.5, 0.0001, 1e-5, 0.00001234, 33.33333333, NaN, Infinity].map((x) => pyG(x)))
      .toEqual(["5", "2.5", "0", "-0", "30", "1e+20", "1.23457e+06", "1.23456e+06", "123456", "0.0001", "1e-05", "1.234e-05", "33.3333", "nan", "inf"]);
  });

  it("int() and float() of text", () => {
    expect([" 12", "+5", "1_000", "١٢", " 7 "].map(pyInt)).toEqual([12, 5, 1000, 12, 7]);
    for (const bad of ["", "1_", "_1", "1__0", "﻿1", "1.0", "- 1"]) expect(raises(() => pyInt(bad)), bad).toBe("ValueError");
    expect([" 1_000.5 ", "nan", "-inf", "Infinity", "1e3", ".5", "5.", true].map(pyFloatOf).map(String)).toEqual(["1000.5", "NaN", "-Infinity", "Infinity", "1000", "0.5", "5", "1"]);
    expect(raises(() => pyFloatOf("0x10"))).toBe("ValueError");
    expect(raises(() => pyFloatOf(null))).toBe("TypeError");
    expect(pyStrip("\x1c a \x85")).toBe("a");
    expect(pyStrip("﻿a")).toBe("﻿a"); // not a space to Python
  });

  it("dates", () => {
    expect(fromordinal(toordinal("2028-02-29"))).toBe("2028-02-29");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(raises(() => addDays("0001-01-01", -1))).toBe("OverflowError");
    expect(strptimeYmd("2026-1-5")).toBe("2026-01-05");
    expect(strptimeYmd("2026-12- 5")).toBe("2026-12-05");
    for (const bad of ["2026-02-30", "2026-12-15 ", "26-12-15", "2026-12-150"]) expect(raises(() => strptimeYmd(bad)), bad).toBe("ValueError");
  });

  it("datetime.fromisoformat", () => {
    const h = (a: string, b: string) => secondsBetween(fromisoformat(b), fromisoformat(a)) / 3600;
    expect(h("2026-12-12T09:00:00-08:00", "2026-12-12T18:00:00+00:00")).toBe(1);
    expect(h("2026-12-12", "2026-12-12T01:30")).toBe(1.5);
    expect(h("20261212T0900", "2026-12-12x10:00")).toBe(1);
    expect(h("2026-12-12T09", "2026-12-12T09.5")).toBeCloseTo(0.5 / 3600); // a decimal mark after the hour, as CPython's C parser reads it
    expect(h("2026-W50-1", "2026-12-07")).toBe(0);
    expect(raises(() => h("2026-12-12T09:00", "2026-12-12T10:00Z"))).toBe("TypeError");
    for (const bad of ["2026-12-12T24:00", "2026-12-12T9:00", "2026-12-12Z", "2026-12-12T", "2026-12-12T10:00+24:00", "2026"]) expect(raises(() => fromisoformat(bad)), bad).toBe("ValueError");
  });
});

describe("occasions", () => {
  it("reads dates as int() does, and odd ones the way Python does", () => {
    expect(parse("1990-12-18")).toEqual([1990, 12, 18]);
    expect(parse(" 12-18 ")).toEqual([null, 12, 18]);
    expect(parse("1990-12-18-01")).toEqual([null, 1990, 12]); // four parts: the first two are month and day
    expect(raises(() => parse("12"))).toBe("IndexError");
    expect(raises(() => parse(12.5))).toBe("ValueError");
  });

  it("puts any day that doesn't exist on Feb 28, not only Feb 29", () => {
    expect(next(2, 29, "2027-01-10")).toBe("2027-02-28");
    expect(next(2, 29, "2028-01-10")).toBe("2028-02-29");
    expect(next(4, 31, "2026-04-15")).toBe("2027-02-28");
    expect(next(13, 45, "2026-01-01")).toBe("2026-02-28");
    expect(next(1, 1, "2026-12-31")).toBe("2027-01-01");
  });

  it("ordinals, with Python's % for negatives", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111, 112, -1, -11].map(ordinal))
      .toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st", "111th", "112th", "-1th", "-11th"]);
  });

  it("lists people's days soonest first", () => {
    const out = fromPeople([
      { name: "Ann", anniversary: "2016-12-20", anniversary_label: "Ann & Bo", likes: "tea" },
      { name: "Bo", birthday: "1990-12-13" }, { name: "Later", birthday: "01-20" }, { name: "Bad", birthday: "soon" },
    ], "2026-12-13");
    expect(out.map((o) => [o.name, o.kind, o.days_away, o.when, o.detail])).toEqual([
      ["Bo", "birthday", 0, "Today", "turns 36"], ["Ann & Bo", "anniversary", 7, "Dec 20", "10th anniversary"],
    ]);
    expect(fromPeople([{ name: "Leap", birthday: "1992-02-29" }], "2027-02-27")[0]!.when).toBe("Feb 28");
    expect(raises(() => fromPeople([{ birthday: "12-14" }], "2026-12-13"))).toBe("KeyError");
  });

  it("reads Google's birthday calendar", () => {
    const out = fromCalendar([
      { summary: "Sam's birthday", start: { date: "2026-12-15" } }, { summary: "Bo's Birthday", start: { dateTime: "2026-12-14T00:00:00Z" } },
      { summary: "Lunch", start: { date: "2026-12-14" } }, { summary: "x", eventType: "birthday", start: { date: "2026-12-12" } },
    ], "2026-12-13");
    expect(out.map((o) => [o.name, o.days_away, o.when])).toEqual([["Sam", 2, "Dec 15"], ["Bo's", 1, "Dec 14"]]);
  });

  it("merges without repeats", () => {
    const o = (name: string, days_away: number) => ({ name, kind: "birthday" as const, days_away, when: "", detail: "", likes: "", relation: "" });
    expect(merge([o("Sam", 2), o("Ann", 1)], [o("sam", 2), o("Sam", 3)]).map((x) => [x.name, x.days_away])).toEqual([["Ann", 1], ["Sam", 2], ["Sam", 3]]);
  });
});

describe("finance", () => {
  it("flags the reader's own rules, in Python's words and numbers", () => {
    expect(evaluate([{ symbol: "AMZN", price: 205.5, change_pct: -5.25 }, { symbol: "MSFT", price: 1234.567, change_pct: 0.1 }],
      [{ symbol: "amzn", shares: 10, buy_below: 210 }, { symbol: "MSFT", shares: 1, sell_above: 1000 }], { big_move_pct: 5, max_weight_pct: 30 })).toEqual([
      "AMZN fell 5.2% (your alert: ±5%).",
      "AMZN at $205.50 is at or below your buy-below price of $210.00.",
      "MSFT at $1,234.57 is at or above your sell-above price of $1,000.00.",
      "AMZN is 62% of your tracked holdings (your limit: 30%).",
      "MSFT is 38% of your tracked holdings (your limit: 30%).",
    ]);
    // a negative alert flags everything; a rule of 0 is off
    expect(evaluate([{ symbol: "A", price: 1, change_pct: 0 }], [{ symbol: "A", buy_below: 0 }], { big_move_pct: -1 })).toEqual(["A fell 0.0% (your alert: ±-1%)."]);
  });
});

describe("mood", () => {
  const dir = mkdtempSync(join(tmpdir(), "dop-mood-test-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("keeps the log as Python writes it", () => {
    const path = join(dir, "a", "mood.json");
    expect(logMood(" Tired ", "2026-12-12", path)).toBe("tired");
    logMood("great", "2026-12-01", path);
    expect(readFileSync(path, "utf-8")).toBe('{\n "2026-12-01": "great",\n "2026-12-12": "tired"\n}');
    expect(logged("2026-12-12", path)).toBe("tired");
    expect(yesterday("2026-12-13", null, path)).toEqual({ mood: "tired", because: "You said yesterday felt tired." });
    expect(raises(() => logMood("sleepy", "2026-12-12", path))).toBe("ValueError");
    writeFileSync(path, JSON.stringify(Object.fromEntries(Array.from({ length: 130 }, (_, i) => [addDays("2026-01-01", i), "meh"]))));
    logMood("good", "2026-12-13", path);
    const kept = Object.keys(JSON.parse(readFileSync(path, "utf-8")));
    expect([kept.length, kept[0], kept.at(-1)]).toEqual([120, "2026-01-12", "2026-12-13"]);
    expect(logged("2026-12-12", join(dir, "none.json"))).toBe(null);
  });

  it("reads yesterday's calendar", () => {
    const meeting = (s: string, e: string, extra = {}) => ({ start: { dateTime: s }, end: { dateTime: e }, attendees: [{ email: "a" }], ...extra });
    const day = (h: number) => [meeting("2026-12-12T09:00:00Z", `2026-12-12T${String(9 + h).padStart(2, "0")}:00:00Z`)];
    expect(meetingHours([...day(2), meeting("2026-12-12T09:00:00Z", "2026-12-12T12:00:00Z", { attendees: [{ self: true, responseStatus: "declined" }, {}] })])).toBe(2);
    expect(moodFrom(null, day(5))).toEqual({ mood: "tired", because: "For yesterday's 5 hours of meetings." });
    expect(moodFrom(null, day(3))).toEqual({ mood: "stressed", because: "For a 1-meeting day yesterday." });
    expect(moodFrom(null, day(2))).toEqual({ mood: "good", because: "" });
    expect(moodFrom(null, [{}])).toEqual({ mood: "great", because: "Yesterday's calendar was wide open." });
    expect(moodFrom("", [])).toEqual({ mood: "good", because: "" });
  });

  it("picks a quote by mood, style and date", () => {
    const q = quoteFor("tired", "2026-12-13", "funny");
    expect(Object.keys(q)).toEqual(["text", "author", "work"]);
    expect(quoteFor("tired", "2026-12-13", "funny")).toEqual(q);
    expect(quoteFor("nonsense", "2026-12-13")).toBeTruthy();
  });
});

describe("quotes and haiku", () => {
  it("parses Yahoo's chart answer", () => {
    const y = (meta: object) => ({ chart: { result: [{ meta }] } });
    expect(parseYahoo("amzn", y({ regularMarketPrice: 210.125, chartPreviousClose: 200 }))).toEqual({ symbol: "AMZN", price: 210.12, change_pct: 5.06 });
    expect(parseYahoo("x", y({ regularMarketPrice: "5", chartPreviousClose: 0, previousClose: 0 }))).toEqual({ symbol: "X", price: 5, change_pct: 0 });
    expect(raises(() => parseYahoo("x", { chart: { result: [] } }))).toBe("IndexError");
    expect(raises(() => parseYahoo("x", y({})))).toBe("KeyError");
  });

  it("counts syllables roughly", () => {
    expect(["Kettle starts to sing", "the inbox can wait a while", "steam fogs the window", "rhythm", "the houses buzzes"].map(syllables)).toEqual([5, 8, 5, 1, 5]); // "while" is two, "window" two
    expect(isHaiku(["Kettle starts to sing", "the inbox can wait a while", "steam fogs the window"])).toBe(true);
    expect(isHaiku(["a", "b"])).toBe(false);
    expect(cap("one two, three", 2)).toBe("one two…");
    expect(cap("one two", 2)).toBe("one two");
    expect(cap(null, 2)).toBe(null);
  });
});
