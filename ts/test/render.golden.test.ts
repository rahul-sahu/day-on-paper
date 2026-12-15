// The page (src/render/template.ts) for the sample with every puzzle set, the schema suite's
// editions, 600 seeded random editions and editions aimed at the template's own branches and number
// habits. Each page is kept as a digest in test/golden/render.json (see test/golden.ts); before the
// Python version was removed every one matched what dayonpaper's Jinja template made from the same
// edition, byte for byte, and the ones Python failed on failed here the same way.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkEdition } from "../src/schema.js";
import { fontFaceCss } from "../src/render/fonts.js";
import { PyError } from "../src/render/py.js";
import { renderHtml, type Puzzle } from "../src/render/template.js";
import { generated, HAND } from "./cases/cases.js";
import { digest, Golden } from "./golden.js";

const PUZZLES: Record<string, Puzzle[]> = JSON.parse(readFileSync(new URL("./cases/puzzles.json", import.meta.url), "utf-8"));
const SETS = Object.keys(PUZZLES);
/** The digest of fontFaceCss(), which matched dayonpaper/fontcss.py's CSS. */
const FONT_CSS = "ac1165e1ba206630";
const FONTS = "/*fonts*/"; // the 700 KB of fonts are swapped for this; their CSS is checked once, below

type Case = { name: string; edition: unknown; puzzles: Puzzle[]; model_label?: string };
type Result = { html: string } | { invalid: true } | { error: string; detail: string };

function ours(c: Case): Result {
  const checked = checkEdition(c.edition);
  if (!checked.ok) return { invalid: true };
  try {
    const html = renderHtml(checked.edition, { puzzles: c.puzzles, model_label: c.model_label });
    return { html: html.replace(fontFaceCss(), FONTS) };
  } catch (e) {
    if (e instanceof PyError) return { error: e.pyType, detail: e.message };
    throw e;
  }
}

function cases(): Case[] {
  const out: Case[] = [];
  // the sample with every puzzle list and a label that needs escaping
  for (const s of SETS) out.push({ name: `sample/${s}`, edition: HAND.sample, puzzles: PUZZLES[s]!, model_label: `Claude <Opus> & "friends" 'n co` });
  Object.entries(HAND).forEach(([n, ed], i) => out.push({ name: n, edition: ed, puzzles: PUZZLES[SETS[i % SETS.length]!]! }));
  // the schema test's 300, then 300 more from another seed
  [...generated(300), ...generated(300, 7)].forEach((ed, i) => {
    const puzzles = PUZZLES[SETS[i % SETS.length]!]!;
    out.push({ name: `generated #${i}`, edition: ed, puzzles, model_label: "Claude" });
    // The generator never sets a low, and a high without one fails (as it did in Python), so render
    // those again with a low to check the rest of their page.
    const w = (ed as { weather?: unknown }).weather;
    if (w && typeof w === "object" && "high" in w) {
      out.push({ name: `generated #${i} with a low`, edition: { ...(ed as object), weather: { ...w, low: -3.5 } }, puzzles: PUZZLES[SETS[(i + 1) % SETS.length]!]! });
    }
  });
  for (const [n, ed] of Object.entries(EXTRA)) out.push({ name: n, edition: ed, puzzles: PUZZLES.chess_riddle! });
  // undefined values vanish in JSON, as they would coming from a model
  return JSON.parse(JSON.stringify(out));
}

const D = "2026-12-13";
const ev = (start: string, end: string, extra: Record<string, unknown> = {}) => ({ start, end, title: "Sync", ...extra });
/** Editions aimed at the template's own branches and number habits. */
const EXTRA: Record<string, unknown> = {
  escaping: {
    date: D, reader: `<script>alert("hi")</script> & 'co'`, city: "Tom & Jerry's <town>",
    weather: { summary: `"Rain" & <wind>`, high: 0.5, low: -0.4, rain_pct: 0, gear: ["sunglasses", "coat"] },
    quote: { text: "<b>bold</b>", author: "A & B", work: "W's", because: `"why"` },
    schedule: [ev("09:00", "10:00", { important: true, with: ["<Ann>", "Bo & Cy"], note: "Bring the 'deck' & <notes>" })],
    all_day: ["<party>"], news_world: [{ headline: "A <b> & c", summary: `"s"`, source: "R&R", topic: "<t>" }],
    news_local: [{ headline: "h", summary: "s", source: "s" }],
    occasions: [{ name: "<Sam>", kind: "birthday", when: "Today", days_away: 0, detail: "turns <34>", gift_idea: "a & b" }],
    markets: [{ symbol: "<X>", price: 1, change_pct: 0 }], market_flags: ["<flag> & 'more'"],
    poem: { kind: "poem", title: "<T>", lines: ["a & b", "<c>", "'d'"] },
  },
  ties_and_zeros: {
    date: D, weather: { summary: "", high: 2.5, low: -0.0, rain_pct: 5 },
    markets: [
      { symbol: "A", price: 0.125, change_pct: -0.0, shares: 3 }, { symbol: "B", price: 2.675, change_pct: -0.004, shares: 0 },
      { symbol: "C", price: 1e22, change_pct: 0.005, shares: 1 }, { symbol: "D", price: 1234567.5, change_pct: -0.005, shares: 0.5 },
      { symbol: "E", price: 0.015, change_pct: 1.005, shares: -2 },
    ],
  },
  holdings_loss: { date: D, markets: [{ symbol: "A", price: 99.995, change_pct: -2.5, shares: 10 }, { symbol: "B", price: 0.1, change_pct: 0.1, shares: 0.3 }] },
  holdings_flat: { date: D, markets: [{ symbol: "A", price: 0, change_pct: 1, shares: 10 }] },
  holdings_infinite: { date: D, markets: [{ symbol: "A", price: "inf", change_pct: 1, shares: 1 }, { symbol: "B", price: 5, change_pct: "nan", shares: "nan" }] },
  wiped_out: { date: D, markets: [{ symbol: "A", price: 1, change_pct: -100, shares: 1 }] },
  high_without_low: { date: D, weather: { summary: "Odd", high: 50 } },
  low_without_high: { date: D, weather: { summary: "Odd", low: 50, gear: ["umbrella", "sunglasses"] } },
  weather_empty: { date: D, weather: {} },
  three_lanes_and_more: { date: D, schedule: [ev("09:00", "11:00"), ev("09:15", "10:00"), ev("09:30", "10:30"), ev("09:45", "12:00"), ev("10:00", "10:05"), ev("23:50", "23:59")] },
  early_and_late: { date: D, schedule: [ev("05:10", "06:00", { with: ["a"] }), ev("22:00", "23:30", { with: ["b"] }), ev("12:00", "11:00")] },
  wrapped_end: { date: D, schedule: [ev("23:59", "00:00", { with: ["a"] }), ev("00:00", "00:00")] },
  heavy_front: { date: D, schedule: [ev("09:00", "10:00", { with: ["a"] }), ev("10:05", "11:00", { with: ["b"] }), ev("11:10", "12:00", { with: ["c"] }), ev("13:00", "14:00", { with: ["d"] }), ev("14:00", "15:00", { with: ["e"] })] },
  focus_blocks: { date: D, schedule: [ev("09:00", "12:00", { title: "Deep Work" }), ev("12:00", "17:40", { title: "Heads-down FOCUS" }), ev("17:30", "18:00", { with: ["x"] })] },
  no_gap: { date: D, schedule: [ev("08:00", "13:00"), ev("13:30", "18:00")] },
  short_meetings: { date: D, schedule: [ev("09:00", "09:00", { with: ["a"] }), ev("09:00", "09:10", { with: ["a"] })] },
  clears_by_lunch: { date: D, schedule: [ev("09:00", "12:30", { with: ["a"] })] },
  over_99_hours: { date: D, schedule: Array.from({ length: 8 }, () => ev("00:00", "23:59", { with: ["a"] })) },
  negative_hours: { date: D, schedule: [ev("20:00", "08:00", { with: ["a"] })] },
  one_event: { date: D, schedule: [ev("09:00", "09:30")], occasions: [{ name: "x", kind: "anniversary", when: "Dec 14", days_away: 1 }, { name: "y", kind: "birthday", when: "Dec 12", days_away: -1 }] },
  leap_day: { date: "2028-02-29", weather: { summary: "Cold", high: -10.5, low: -20.5, gear: ["coat"] } },
  sunny: { date: "2027-06-21", weather: { summary: "Sun", high: 90, low: 70, gear: ["sunglasses"] } },
  empty_reader: { date: D, reader: "", city: "" },
};

describe("the page keeps its results", () => {
  const all = cases();

  it("embeds the bundled fonts' @font-face CSS", () => {
    expect(fontFaceCss().length).toBeGreaterThan(700_000);
    expect(digest(fontFaceCss())).toBe(FONT_CSS);
  });

  it("renders every edition as before", () => {
    const golden = new Golden("render");
    const diffs: string[] = [];
    let pages = 0, refused = 0, failed = 0;
    const kinds: string[] = [];
    all.forEach((c, i) => {
      const t = ours(c);
      if ("html" in t) pages++;
      else if ("invalid" in t) refused++;
      else { failed++; kinds.push(t.error); }
      // a page whole; a refusal; a failure by the kind of error, as Python's were compared
      const d = golden.check(i, c.name, "html" in t ? t.html : "invalid" in t ? "(refused)" : `(failed: ${t.error})`);
      if (d) diffs.push(d);
    });
    diffs.push(...golden.finish());
    expect(diffs.slice(0, 10)).toEqual([]);
    console.log(`render: ${pages} pages kept, ${failed} fail as Python did (${[...new Set(kinds)].join(", ")}), ${refused} refused by the schema`);
    expect(pages).toBeGreaterThan(240);
    expect(failed).toBeGreaterThan(3); // the Python crashes the port copies are exercised
  });
});
