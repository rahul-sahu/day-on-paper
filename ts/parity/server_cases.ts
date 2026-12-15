// Inputs for the server comparison (test/server.parity.test.ts): each of server.py's twelve tools,
// called with the arguments an assistant sends, in a sandbox with or without the reader's config,
// plus the tools' names, descriptions, parameters and the server's instructions, and
// `dayonpaper tool`. "<T>" is each case's folder (see parity/core_env.ts).
import { readFileSync } from "node:fs";
import type { Canned, CoreCase } from "./core_env.js";
import { TEMPLATE } from "../src/core/config.js";
import { FEEDS } from "./core_cases.js";

const SAMPLE = JSON.parse(readFileSync(new URL("../test/fixtures/sample_edition.json", import.meta.url), "utf-8"));
const CFG = "home/.dayonpaper/config.toml";
const NAMES = ["get_newspaper_spec", "get_reader_profile", "save_reader_profile", "get_quotes", "render_newspaper", "get_headlines",
  "get_weather", "get_daily_quote", "print_newspaper", "show_newspaper", "save_delivery_preference", "list_printers"];

const READER = `reader = "Ada"
city = "Seattle, WA"
latitude = 47.6062
longitude = -122.3321

[news]
interests = ["jazz", "chess"]
tone = "serious"

[finance]
enabled = true
big_move_pct = 2
max_weight_pct = 40
stocks = [
  { symbol = "aapl", shares = 10, buy_below = 220 },
  { symbol = "MSFT", shares = 2, sell_above = 390 },
  { symbol = "NVDA" },
]

[[people]]
name = "Sam"
relation = "sister"
birthday = "03-14"
likes = ["tea"]

[[people]]
name = "Kim"

[puzzles]
prefer = ["riddle"]

[fun]
quote_style = "funny"

[printer]
name = "Office"

[delivery]
method = "print"
`;

const Y = (s: string) => `https://query1.finance.yahoo.com/v8/finance/chart/${s}`;
const chart = (price: number, prev: number) => ({ body: JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: price, chartPreviousClose: prev } }] } }) });
const YAHOO: Record<string, Canned> = {
  [Y("AAPL")]: chart(212.5, 220), [Y("MSFT")]: chart(400, 395), [Y("NVDA")]: chart(140.25, 139), [Y("TSLA")]: { status: 404, body: "" },
};
const METEO = `https://api.open-meteo.com/v1/forecast`;
const LPSTAT = "#!/bin/sh\nprintf 'printer Office is idle.\\nprinter Home_Laser disabled\\nsystem default destination: Office\\n'\n";
const LP_OK = "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"$HOME/../lp-args.txt\"\necho 'request id is Office-42 (1 file(s))'\n";
const LP_FAIL = "#!/bin/sh\necho 'lp: Error - no default destination available.' >&2\nexit 1\n";
const PDF = { "out/dayonpaper-2026-12-13.pdf": "%PDF-1.4 fake", "out/notes.txt": "x", "elsewhere/dayonpaper-2026-12-13.pdf": "%PDF" };

const tool = (name: string, kwargs: Record<string, unknown> = {}, extra: Omit<CoreCase, "fn" | "args"> = {}): CoreCase =>
  ({ fn: `server.${name}`, args: [kwargs], ...extra });

const PROFILE = { name: "Ada", city: "Seattle, WA", latitude: 47.60621, longitude: -122.33207, interests: ["jazz", "chess"],
  puzzles: ["Chess", "riddles"], quote_style: "funny" };

function toolCases(): CoreCase[] {
  const out: CoreCase[] = [
    { fn: "server.instructions" }, { fn: "server.tools" },
    ...NAMES.flatMap((n) => [{ fn: "server.description", args: [n] }, { fn: "server.signature", args: [n] }]),
    tool("get_newspaper_spec"),
    tool("get_reader_profile"),
    tool("get_reader_profile", {}, { files: { [CFG]: TEMPLATE } }),
    tool("get_reader_profile", {}, { files: { [CFG]: READER } }),
    tool("get_reader_profile", {}, { files: { [CFG]: "reader = \n" } }),
    tool("get_reader_profile", {}, { files: { [CFG]: "[finance]\nenabled = false\nstocks = [{ symbol = \"X\" }]\n[delivery]\nmethod = \"fax\"\n" } }),
    tool("save_reader_profile", PROFILE),
    tool("save_reader_profile", { ...PROFILE, timezone: "America/Los_Angeles", fahrenheit: true }, { files: { [CFG]: TEMPLATE } }),
    tool("save_reader_profile", { ...PROFILE, latitude: 48.85341, longitude: 2.3488, city: " Paris ", name: " Zoë ", fahrenheit: false, timezone: "Europe/Paris" }, { files: { [CFG]: READER } }),
    tool("save_reader_profile", { ...PROFILE, puzzles: ["sudoku", "word search", "crossword", "chess", "Sudokus", "kakuro"], quote_style: "Motivational quotes" }),
    tool("save_reader_profile", { ...PROFILE, puzzles: [], quote_style: "a MIX please" }),
    tool("save_reader_profile", { ...PROFILE, puzzles: ["riddle", "chess", "wordsearch"] }),
    tool("save_reader_profile", { ...PROFILE, name: "", city: "x".repeat(61), latitude: 91, longitude: 0, interests: [], quote_style: "serious", timezone: "Mars/Olympus" }),
    tool("save_reader_profile", { ...PROFILE, name: "n".repeat(41), interests: ["a", "b", "c", "d", "e", "f", "g", "h", "i"] }),
    tool("save_reader_profile", { ...PROFILE, interests: ["  ", "", "ok", "y".repeat(41)], longitude: -180.5 }),
    // a float, as MCP's argument check hands Python (`dayonpaper tool` with -90 would save "-90" in
    // Python; the port can't tell 90 from 90.0 and saves "-90.0" either way)
    tool("save_reader_profile", { ...PROFILE, latitude: { float: -90 }, longitude: { float: 180 }, interests: [" padded "], timezone: "UTC" }),
    tool("save_reader_profile", { ...PROFILE, quote_style: "" }),
    tool("save_reader_profile", { ...PROFILE, latitude: 47.123456789, longitude: 8.000049 }),
    tool("get_quotes", { symbols: ["AAPL", "tsla"] }, { http: YAHOO }),
    tool("get_quotes", {}, { http: YAHOO, files: { [CFG]: READER } }),
    tool("get_quotes", { symbols: null }, { http: YAHOO, env: { DAYONPAPER_TICKERS: "MSFT,,NVDA" } }),
    tool("get_quotes", { symbols: [] }, { http: YAHOO, files: { [CFG]: READER.replace("enabled = true", "enabled = false") }, env: { DAYONPAPER_TICKERS: "AAPL" } }),
    tool("get_quotes", {}, { http: YAHOO }),
    tool("render_newspaper", { edition: SAMPLE, model_label: "Claude Opus" }),
    tool("render_newspaper", { edition: { date: "2026-12-13" } }, { files: { [CFG]: READER } }),
    tool("render_newspaper", { edition: SAMPLE }, { env: { DAYONPAPER_ARCHIVE: "off" } }),
    tool("render_newspaper", { edition: SAMPLE }, { files: { [CFG]: "[archive]\nenabled = false\n" } }),
    tool("render_newspaper", { edition: { ...SAMPLE, date: "2026-12-13" }, model_label: "" }, { files: {
      "out/archive/2026/2026-12-13/paper.pdf": "%PDF from an earlier run", "out/archive/2025/2025-01-01/edition.json": "{}" } }),
    tool("render_newspaper", { edition: { date: "2026-02-30", news_world: [{ headline: "x" }] } }),
    tool("render_newspaper", { edition: { date: "2026-12-13", weather: { gear: ["parasol"] }, poem: { kind: "sonnet", lines: ["a"] } } }),
    tool("render_newspaper", { edition: "not an object" }),
    tool("get_headlines", { feeds: { World: "https://feeds.example.org/rss", Tech: "https://atom.example.org/feed", Down: "https://down.example.org/" } }, { http: {
      "https://feeds.example.org/rss": { body: FEEDS.bbc! }, "https://atom.example.org/feed": { body: FEEDS.atom! }, "https://down.example.org/": { status: 500 } } }),
    tool("get_headlines", {}),
    tool("get_weather", { latitude: 47.6, longitude: -122.3 }, { http: { [METEO]: { body: JSON.stringify({ daily: { weather_code: [61], temperature_2m_max: [48.2], temperature_2m_min: [39.9], precipitation_probability_max: [85], uv_index_max: [1.2] } }) } } }),
    tool("get_weather", { latitude: 48.85, longitude: 2.35, fahrenheit: false }, { http: { [METEO]: { body: JSON.stringify({ daily: { weather_code: [0], temperature_2m_max: [21.5], temperature_2m_min: [10.5], uv_index_max: [6] } }) } } }),
    tool("get_weather", { latitude: 0.5, longitude: 0.25 }, { http: { [METEO]: { status: 500 } } }),
    tool("get_weather", { latitude: 1.5, longitude: 2.5 }),
    ...["great", "good", "meh", "tired", "stressed", "GOOD", "unknown", ""].flatMap((mood) =>
      ["", "funny", "motivational", "mix", "stoic"].map((style) => tool("get_daily_quote", { mood, style }))),
    tool("get_daily_quote"),
    tool("get_daily_quote", {}, { files: { [CFG]: READER } }),
    tool("get_daily_quote", { mood: "tired" }, { files: { [CFG]: "[fun]\nquote_style = \"motivational\"\n" } }),
    tool("print_newspaper", { pdf_path: "<T>/out/dayonpaper-2026-12-13.pdf" }, { files: PDF, bin: { lp: LP_OK } }),
    tool("print_newspaper", { pdf_path: "<T>/out/dayonpaper-2026-12-13.pdf", printer: "Home_Laser", duplex: false }, { files: { ...PDF, [CFG]: READER }, bin: { lp: LP_OK } }),
    tool("print_newspaper", { pdf_path: "<T>/out/dayonpaper-2026-12-13.pdf" }, { files: { ...PDF, [CFG]: READER }, bin: { lp: LP_OK } }),
    tool("print_newspaper", { pdf_path: "<T>/out/../out/dayonpaper-2026-12-13.pdf" }, { files: PDF, bin: { lp: LP_FAIL } }),
    tool("print_newspaper", { pdf_path: "<T>/out/dayonpaper-2026-12-13.pdf" }, { files: PDF }),
    tool("print_newspaper", { pdf_path: "<T>/elsewhere/dayonpaper-2026-12-13.pdf" }, { files: PDF, bin: { lp: LP_OK } }),
    tool("print_newspaper", { pdf_path: "<T>/out/notes.txt" }, { files: PDF, bin: { lp: LP_OK } }),
    tool("print_newspaper", { pdf_path: "<T>/out/missing.pdf" }, { files: PDF, bin: { lp: LP_OK } }),
    tool("print_newspaper", { pdf_path: "~/../out/dayonpaper-2026-12-13.pdf" }, { files: PDF, bin: { lp: LP_OK } }),
    tool("show_newspaper", { pdf_path: "<T>/elsewhere/dayonpaper-2026-12-13.pdf" }, { files: PDF }),
    tool("show_newspaper", { pdf_path: "<T>/out/missing.pdf" }),
    tool("save_delivery_preference", { method: " Chat " }),
    tool("save_delivery_preference", { method: "print", printer: "Office" }, { files: { [CFG]: READER } }),
    tool("save_delivery_preference", { method: "both", printer: "" }, { files: { [CFG]: TEMPLATE } }),
    tool("save_delivery_preference", { method: "fax" }),
    tool("list_printers", {}, { bin: { lpstat: LPSTAT } }),
    tool("list_printers"),
    // wrong arguments raise TypeError, with Python's wording
    tool("get_weather", { latitude: 1 }),
    tool("get_weather", {}),
    tool("get_daily_quote", { mood: "good", colour: "red" }),
    tool("get_reader_profile", { a: 1, b: 2 }),
    tool("save_reader_profile", { name: "x" }),
    tool("list_printers", { printer: "x" }),
  ];
  return out;
}

function cliCases(): CoreCase[] {
  const cli = (name: unknown, raw: string, extra: Omit<CoreCase, "fn" | "args"> = {}): CoreCase => ({ fn: "cli.tool", args: [name, raw], ...extra });
  return [
    cli(null, "{}"), cli("", "{}"), cli("nope", "{}"), cli("get_daily_quote", "{\"mood\": \"tired\", \"style\": \"funny\"}"),
    cli("get_daily_quote", ""), cli("get_daily_quote", "not json"), cli("get_daily_quote", "[1, 2]"), cli("get_daily_quote", "null"),
    cli("get_daily_quote", "{\"mood\": \"good\", \"extra\": 1}"), cli("get_weather", "{}"),
    cli("get_daily_quote", "@<T>/args.json", { files: { "args.json": "{\"mood\": \"meh\", \"style\": \"motivational\"}" } }),
    cli("get_daily_quote", "@<T>/missing.json"), cli("get_daily_quote", "@<T>/home"),
    cli("get_reader_profile", "{}", { files: { [CFG]: READER } }),
    cli("save_delivery_preference", "{\"method\": \"fax\"}"), cli("save_delivery_preference", "{\"method\": \"chat\"}"),
    cli("show_newspaper", "{\"pdf_path\": \"nowhere.pdf\"}"),
    cli("list_printers", "{}", { bin: { lpstat: LPSTAT } }),
    cli("render_newspaper", JSON.stringify({ edition: { date: "2026-12-13", news_world: Array(9).fill({ headline: "h", summary: "s", source: "x" }) } })),
    cli("get_newspaper_spec", "{}"),
  ];
}

export function serverCases(): CoreCase[] {
  return [...toolCases(), ...cliCases()];
}
