// Inputs for the schema and page suites (test/schema.golden.test.ts, test/render.golden.test.ts):
// hand-picked edge cases, then seeded random editions that mix good values with the odd ones
// models really send.
import { readFileSync } from "node:fs";

const SAMPLE = JSON.parse(readFileSync(new URL("../fixtures/sample_edition.json", import.meta.url), "utf-8"));
const D = "2026-12-13";
const bite = (h = "A short headline", s = "One plain sentence.") => ({ headline: h, summary: s, source: "Reuters" });
const ev = (start: string, extra: Record<string, unknown> = {}) => ({ start, end: "23:00", title: "Meeting", ...extra });
const occ = (days_away: unknown, name = "Sam") => ({ name, kind: "birthday", when: "Dec 18", days_away });
const many = (n: number, f: (i: number) => unknown) => Array.from({ length: n }, (_, i) => f(i));

export const HAND: Record<string, unknown> = {
  sample: SAMPLE,
  minimal: { date: D },
  missing_date: {},
  not_an_object: "hello",
  date_forms: { date: "2026-12-13T00:00:00Z" },
  date_with_time: { date: "2026-12-13T09:00:00" },
  date_timestamp: { date: 1797120000 },
  date_ms: { date: 1797120000000 },
  date_text_timestamp: { date: "1797120000" },
  date_bad_day: { date: "2026-02-30" },
  date_short: { date: "2026-2-3" },
  date_year_5: { date: "0005-03-01" },
  date_year_0: { date: "0000-01-01" },
  date_year_99_leap: { date: "0096-02-29" },
  times_padded: { date: D, schedule: [ev("9:05"), ev("07:00"), ev("13:30")] },
  time_bad: { date: D, schedule: [ev("25:00"), ev("9.30"), ev("noon")] },
  too_many_important: { date: D, schedule: many(4, (i) => ev(`1${i}:00`, { important: true })) },
  important_as_text: { date: D, schedule: [ev("10:00", { important: "yes" }), ev("11:00", { important: "off" }), ev("12:00", { important: "maybe" })] },
  fifteen_events: { date: D, schedule: many(15, (i) => ev(`${String(i + 6).padStart(2, "0")}:00`)) },
  same_start_stable: { date: D, schedule: [ev("10:00", { title: "b" }), ev("10:00", { title: "a" }), ev("09:00", { title: "c" })] },
  attendees: { date: D, schedule: [ev("10:00", { with: ["a", "b", "c", "d", "e", "f"] }), ev("11:00", { with_: ["x"] })] },
  note_too_long: { date: D, schedule: [ev("10:00", { note: "word ".repeat(26) })] },
  headline_limit: { date: D, news_world: [bite("one two three four five six seven eight nine ten"), bite("one two three four five six seven eight nine ten eleven")] },
  summary_limit: { date: D, news_local: [bite("ok", "w ".repeat(36))] },
  too_much_world: { date: D, news_world: many(9, () => bite()) },
  too_much_local: { date: D, news_local: many(5, () => bite()) },
  both_lists_bad_and_item_bad: { date: D, news_world: many(9, () => bite()), news_local: [{ headline: "x" }] },
  bite_missing_source: { date: D, news_world: [{ headline: "x", summary: "y" }] },
  weather_text: { date: D, weather: "Sunny and cold" },
  weather_object: { date: D, weather: { summary: "Rain", high: "48", low: 40, rain_pct: "80", uv: true, gear: ["umbrella", "coat"] } },
  weather_bad_gear: { date: D, weather: { gear: ["parasol"] } },
  weather_number: { date: D, weather: 7 },
  rain_fraction: { date: D, weather: { rain_pct: 12.5 } },
  markets_lax: { date: D, markets: [{ symbol: "AAPL", price: "212.50", change_pct: "-1.2", shares: "10" }, { symbol: "X", price: "1_000", change_pct: 0 }] },
  markets_bad: { date: D, markets: [{ symbol: "AAPL", price: "n/a", change_pct: null }, { symbol: 5, price: 1, change_pct: 1 }] },
  market_infinite: { date: D, markets: [{ symbol: "Z", price: "inf", change_pct: "nan" }] },
  flags_cut: { date: D, market_flags: ["a", "b", "c", "d", "e"] },
  occasions_sorted: { date: D, occasions: [occ(9, "a"), occ(0, "b"), occ("3", "c"), occ(3.0, "d"), occ(true, "e"), occ(12, "f"), occ(1, "g"), occ(2, "h")] },
  occasion_fraction: { date: D, occasions: [occ(2.5)] },
  occasion_kind_bad: { date: D, occasions: [{ name: "x", kind: "wedding", when: "Today" }] },
  gift_too_long: { date: D, occasions: [{ ...occ(1), gift_idea: "g ".repeat(15) }] },
  quote_ok: { date: D, quote: { text: "Keep going.", author: "Someone", because: "For a long week." } },
  quote_missing_author: { date: D, quote: { text: "x" } },
  poem_ok: { date: D, poem: { lines: ["  cold morning light  ", "", "coffee steams beside the page", "the day waits, folded"] } },
  poem_short: { date: D, poem: { lines: ["one", "  ", "two"] } },
  poem_long_line: { date: D, poem: { kind: "poem", lines: ["a", "b", "one two three four five six seven eight nine ten it's"] } },
  poem_quote_marks: { date: D, poem: { lines: ["a", "b", `he said "it's" one two three four five six seven eight`] } },
  poem_kind_bad: { date: D, poem: { kind: "sonnet", lines: ["a", "b", "c"] } },
  lead_note_long: { date: D, lead_note: "w ".repeat(26) },
  lead_note_null: { date: D, lead_note: null, reader: null, city: "Seattle" },
  reader_number: { date: D, reader: 42 },
  unicode_spaces: { date: D, news_world: [bite("one two three\tfour\nfive six seven eight nine ten eleven")] },
  extra_keys_ignored: { date: D, extra: 1, news_world: [{ ...bite(), mood: "x" }] },
  puzzle_words: { date: D, puzzle_words: ["alpha", "beta"], all_day: ["Holiday party"] },
  all_day_bad: { date: D, all_day: [1, "ok"] },
};

// ---- seeded random editions ---------------------------------------------------------------------

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

export function generated(n: number, seed = 20261213): unknown[] {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const out: unknown[] = [];
  for (let i = 0; i < n; i++) {
    // About half the editions keep every value inside the rules, so both outcomes get exercised.
    const clean = r() < 0.5;
    const opt = <T>(good: readonly T[], bad: readonly T[]): T => pick(clean ? good : [...good, ...bad]);
    const text = (maxWords: number) => many(1 + Math.floor(r() * maxWords), () => pick(["news", "rain", "city", "vote", "chip", "AI", "park", "bus"])).join(" ");
    const num = () => opt<unknown>([1, 2.5, "3.75", -4, "  5 ", true, 0], ["x", null]);
    const int = () => opt<unknown>([0, 1, 2, "3", 4.0, true, "7", -1, 14], [2.5, "x"]);
    const time = () => opt(["9:00", "09:30", "14:00", "23:59", "12:00", "6:45", "18:15"], ["7:5", "24:00"]);
    const count = (good: number, bad: number) => Math.floor(r() * (clean ? good : bad));
    out.push({
      date: opt<unknown>([D, "2026-12-13T00:00:00", "2027-01-01", 1797120000], ["2026-13-01"]),
      reader: pick([null, "Rahul", undefined]),
      city: pick([null, "Seattle"]),
      weather: pick([null, "Clear", { summary: "Wind", high: num(), rain_pct: int(), gear: pick([[], ["jacket"], ["boots"]]) }]),
      lead_note: opt([null, text(12)], [text(30)]),
      news_world: many(count(9, 10), () => ({ headline: text(clean ? 10 : 12), summary: text(clean ? 35 : 40), source: "AP", topic: pick(["", "AI"]) })),
      news_local: many(count(5, 6), () => ({ headline: text(clean ? 10 : 11), summary: text(20), source: "Times" })),
      schedule: many(count(16, 16), () => ({ start: time(), end: time(), title: text(4), important: r() < (clean ? 0.05 : 0.2), with: many(Math.floor(r() * 6), () => "Ann"), note: text(opt([5, 25], [30])) })),
      markets: many(Math.floor(r() * 4), () => ({ symbol: "VOO", price: num(), change_pct: num() })),
      market_flags: many(Math.floor(r() * 6), () => "flag"),
      occasions: many(Math.floor(r() * 8), () => ({ name: text(2), kind: pick(["birthday", "anniversary"]), when: "Today", days_away: int(), gift_idea: text(opt([5, 14], [16])) })),
      poem: pick([null, { lines: many((clean ? 3 : 2) + Math.floor(r() * (clean ? 4 : 6)), () => text(opt([5, 10], [11]))) }]),
    });
  }
  return out;
}
