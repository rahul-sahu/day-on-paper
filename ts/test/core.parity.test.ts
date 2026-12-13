// Python is the reference for the computer's side of Day on Paper: config edits, the archive,
// feed, weather and quote parsing, the launchd plist, printing and delivery go through
// dayonpaper's modules (ts/parity/core_py.py) and through src/core/, in a fresh folder each, with
// the same files, programs and canned HTTP answers, and the results, the files left behind and
// the requests made must match. Runs wherever python3 can import pydantic and jinja2; set
// DOP_PARITY=require to make a missing Python a failure, not a skip.
//
// What is evened out before comparing, and why:
// - the text of errors from the TOML and JSON parsers (smol-toml's and V8's wording is not
//   tomllib's or json's); the exception's type still has to match. XML errors are compared
//   whole: the port words them as expat does, place included.
// - the program in the plist's ProgramArguments: Python runs `python -m dayonpaper.cli run`, the
//   port runs its own copy of the bundle (`node .../app/index.js run`); the rest must match
// - a float that is a whole number, which Python's json writes as 47.0 and JavaScript's as 47
//   (both sides are compared as parsed JSON, where they are the same number)
import { writeFileSync } from "node:fs";
import { describe, expect, it, beforeAll } from "vitest";
import HTML5 from "../src/core/html5-entities.json" with { type: "json" };
import * as archive from "../src/core/archive.js";
import { init, load, saveProfile, saveSettings, setValues, TEMPLATE, type TomlValue } from "../src/core/config.js";
import { explainPrintError, method } from "../src/core/deliver.js";
import { parsedateTz, rfc2822ToIso } from "../src/core/emaildate.js";
import { buildCommand, listPrinters, printPdf } from "../src/core/printing.js";
import { dateFromIsoformat } from "../src/core/py.js";
import { getQuotes } from "../src/core/quotes.js";
import { parseTime, plistDict, plistXml, type PlistValue } from "../src/core/schedule.js";
import { buildFeeds, forecast, formatWeather, gear, geocode, getHeadlines, getWeather, googleNews, parseFeed, sourceName } from "../src/core/sources.js";
import { unescape } from "../src/core/unescape.js";
import { coreCases } from "../parity/core_cases.js";
import { diff, havePython, numbers, python, runCase, sortedFiles, type CoreCase, type Outcome } from "../parity/core_env.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
const TS: Record<string, (...a: any[]) => unknown> = {
  "config.TEMPLATE": () => TEMPLATE,
  "config.set_values": (text, changes) => setValues(text, changes as Record<string, TomlValue>),
  "config.save_settings": (changes) => saveSettings(changes),
  "config.save_profile": (answers) => saveProfile(numbers(answers) as never),
  "config.load": () => load(),
  "config.init": (force = false) => init(undefined, force),
  "archive.enabled": (sections) => archive.enabled(sections),
  "archive.save": (e, r, m = "", out = null) => archive.save(e, r, m, out),
  "archive.rebuild_index": (base) => archive.rebuildIndex(base),
  "archive.days": (base, year = null) => archive.days(base, year),
  "archive.load": (base, day) => archive.load(base, day),
  "date.fromisoformat": (s) => dateFromIsoformat(s),
  // Python's tuple carries three fields nothing reads (weekday 0, yearday 1, isdst -1)
  "email.parsedate_tz": (s) => { const t = parsedateTz(s); return t && [...t.slice(0, 6), 0, 1, -1, t[6]]; },
  "email.parsedate_to_datetime": (s) => rfc2822ToIso(s),
  "html.unescape": (s) => unescape(s),
  "html.entities": () => HTML5,
  "sources.google_news": (q) => googleNews(q),
  "sources.build_feeds": (cfg, city) => buildFeeds(cfg, city),
  "sources.parse_feed": (xml, section, source, limit) => parseFeed(xml, section, source, limit),
  "sources._source_name": (url, title) => sourceName(url, title),
  "sources.get_headlines": (feeds, per, timeout) => getHeadlines(feeds, per, timeout),
  "sources.format_weather": (p, f) => formatWeather(p, f),
  "sources.gear": (code, high, rain, uv, f) => gear(code, high, rain, uv, f),
  "sources.forecast": (p, f) => forecast(p, f),
  "sources.get_weather": (lat, lon, f) => getWeather(numbers(lat) as number, numbers(lon) as number, f),
  "sources.geocode": (city) => geocode(city),
  "quotes.get_quotes": (symbols) => getQuotes(symbols),
  "schedule.parse_time": (at) => parseTime(at),
  "schedule.plist_dict": (h, m, logDir, exe, which, env) =>
    plistDict(h, m, logDir, { runner: { executable: exe, script: "<script>" }, which: (n) => which[n] ?? null, env, electron: false }),
  "plistlib.dumps": (d) => plistXml(d as Record<string, PlistValue>),
  "printing.list_printers": () => listPrinters(),
  "printing.build_command": (pdf, printer, duplex, copies) => buildCommand(pdf, printer, duplex, copies),
  "printing.print_pdf": (pdf, printer = null, duplex = true) => printPdf(pdf, printer, duplex),
  "deliver.method": (sections) => method(sections),
  "deliver.explain_print_error": (e) => explainPrintError(e),
};

/** JSON's error messages, inside results (get_quotes' `errors`): the type stays, the wording goes. */
function jsonWording(v: unknown): unknown {
  if (typeof v === "string") return v.startsWith("JSONDecodeError: ") ? "JSONDecodeError: (parser's wording)" : v;
  if (Array.isArray(v)) return v.map(jsonWording);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, jsonWording(x)]));
  return v;
}

/** Even out what the header comment lists. */
function normal(c: CoreCase, o: Outcome): unknown {
  const out: any = jsonWording({ ...o, files: sortedFiles(o.files) });
  if ("error" in out && ["TOMLDecodeError", "JSONDecodeError"].includes(out.error)) out.msg = "(parser's wording)";
  if (c.fn === "html.entities") out.ok = Object.fromEntries(Object.entries(out.ok).sort(([a], [b]) => (a < b ? -1 : 1)));
  if (c.fn === "schedule.plist_dict" && "ok" in out) {
    const args = out.ok.ProgramArguments as string[];
    out.ok = { ...out.ok, ProgramArguments: [args[0], "(program)", args.at(-1)] };
  }
  return out;
}

describe.skipIf(!havePython)("the computer's side matches Python", () => {
  const cases = coreCases();
  let py: Outcome[] = [];
  beforeAll(() => { py = python(cases); }, 300_000);

  it("gives the same results, files, requests and errors", async () => {
    const diffs: string[] = [];
    const counts: Record<string, { cases: number; errors: number }> = {};
    for (const [i, c] of cases.entries()) {
      const f = TS[c.fn];
      if (!f) throw new Error(`no TypeScript call for ${c.fn}`);
      const ts = await runCase(c, (args) => f(...args));
      const k = (counts[c.fn] ??= { cases: 0, errors: 0 });
      k.cases++;
      if ("error" in py[i]!) k.errors++;
      const d = diff(`${c.fn}(${JSON.stringify(c.args ?? []).slice(0, 200)})`, normal(c, py[i]!), normal(c, ts));
      if (d) diffs.push(d);
    }
    if (diffs.length && process.env.DOP_PARITY_DIFFS) writeFileSync(process.env.DOP_PARITY_DIFFS, diffs.join("\n\n"));
    expect(diffs.slice(0, 10)).toEqual([]);
    console.log(`core parity, ${cases.length} cases: ` +
      Object.entries(counts).map(([fn, n]) => `${fn} ${n.cases}${n.errors ? ` (${n.errors} raise)` : ""}`).join(", "));
    for (const fn of Object.keys(TS)) expect(counts[fn]?.cases, fn).toBeGreaterThan(0);
  }, 300_000);
});
