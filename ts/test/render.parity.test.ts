// Runs only when DOP_PARITY is set (the CI parity job pins the Python version), because
// other Python versions parse some malformed dates differently. DOP_PARITY=require also
// makes a missing Python a failure.
// Python is the reference: the same editions and puzzles go through dayonpaper's Jinja template
// (ts/parity/render_py.py, with build()'s own context) and through src/render/template.ts, and the
// pages must match. Runs wherever python3 can import pydantic and jinja2, which CI sets up; set
// DOP_PARITY=require to make a missing Python a failure, not a skip.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { checkEdition, type Edition } from "../src/schema.js";
import { fontFaceCss } from "../src/render/fonts.js";
import { PyError } from "../src/render/py.js";
import { renderHtml, type Puzzle } from "../src/render/template.js";
import { generated, HAND } from "../parity/cases.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const PY = process.env.DOP_PYTHON ?? "python3";
const havePython = spawnSync(PY, ["-c", "import pydantic, jinja2, markupsafe"], { cwd: REPO }).status === 0;
if (!havePython && process.env.DOP_PARITY === "require") throw new Error(`${PY} with pydantic and jinja2 is required for parity tests`);

const PUZZLES: Record<string, Puzzle[]> = JSON.parse(readFileSync(new URL("../parity/puzzles.json", import.meta.url), "utf-8"));
const SETS = Object.keys(PUZZLES);
const FONTS = "/*fonts*/"; // both sides swap the 700 KB of fonts for this; the CSS is compared once, below

type Case = { name: string; edition: unknown; puzzles: Puzzle[]; model_label?: string };
type PyResult = { html: string } | { invalid: true } | { error: string; detail: string };

function python(input: unknown): any {
  const r = spawnSync(PY, ["ts/parity/render_py.py"], {
    cwd: REPO, input: JSON.stringify(input), encoding: "utf-8", env: { ...process.env, PYTHONPATH: REPO },
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}

/** For pointing at a difference: any run of whitespace counts as one space. */
const normal = (html: string) => html.replace(/[ \t\n\r]+/g, " ").trim();

function ours(c: Case): PyResult {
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
    // The generator never sets a low, and Python fails on a high without one (both sides are checked
    // to fail alike above), so render those again with a low to compare the rest of their page.
    const w = (ed as { weather?: unknown }).weather;
    if (w && typeof w === "object" && "high" in w) {
      out.push({ name: `generated #${i} with a low`, edition: { ...(ed as object), weather: { ...w, low: -3.5 } }, puzzles: PUZZLES[SETS[(i + 1) % SETS.length]!]! });
    }
  });
  for (const [n, ed] of Object.entries(EXTRA)) out.push({ name: n, edition: ed, puzzles: PUZZLES.chess_riddle! });
  // undefined values vanish in JSON, so both sides see the same thing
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

describe.skipIf(!havePython || !process.env.DOP_PARITY)("page matches Python", () => {
  const all = cases();
  // A skipped describe still runs its body, so ask Python only once the tests really run.
  let py: PyResult[] = [];
  let pyFonts = "";
  beforeAll(() => {
    pyFonts = python({ fonts: true }).css;
    py = (python(all) as PyResult[]).map((r) => ("html" in r ? { html: r.html.replace(pyFonts, FONTS) } : r));
  }, 120_000);

  it("embeds the same @font-face CSS", () => {
    expect(fontFaceCss().length).toBeGreaterThan(700_000);
    expect(fontFaceCss() === pyFonts).toBe(true); // not toEqual: a 700 KB diff helps nobody
  });

  it("renders every edition the same", () => {
    const diffs: string[] = [];
    let pages = 0, exact = 0, refused = 0, failed = 0;
    const kinds: string[] = [];
    all.forEach((c, i) => {
      const p = py[i]!;
      const t = ours(c);
      if ("html" in p && "html" in t) {
        pages++;
        if (p.html === t.html) exact++;
        else {
          // the port copies the template's own whitespace, so the pages match byte for byte;
          // the message shows the first difference with whitespace runs squeezed
          const a = normal(p.html), b = normal(t.html);
          let k = 0;
          while (k < a.length && a[k] === b[k]) k++;
          diffs.push(`${c.name}${a === b ? " (whitespace only)" : ""}: py=…${a.slice(Math.max(0, k - 80), k + 80)}… ts=…${b.slice(Math.max(0, k - 80), k + 80)}…`);
        }
      } else if ("invalid" in p && "invalid" in t) refused++;
      else if ("error" in p && "error" in t && p.error === t.error) { failed++; kinds.push(p.error); }
      else diffs.push(`${c.name}: py=${JSON.stringify(p).slice(0, 200)} ts=${JSON.stringify(t).slice(0, 200)}`);
    });
    expect(diffs).toEqual([]);
    console.log(`render parity: ${pages} pages compared (${exact} byte for byte), ${failed} failed the same way (${[...new Set(kinds)].join(", ")}), ${refused} refused by both schemas`);
    expect(exact).toBe(pages);
    expect(pages).toBeGreaterThan(240);
    expect(failed).toBeGreaterThan(3); // the Python crashes the port copies are exercised
  });
});
