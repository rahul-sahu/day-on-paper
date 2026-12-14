// The twelve tools of dayonpaper/server.py, as plain functions: the same names, parameters and
// defaults, the same descriptions and the same JSON back. The MCP server (src/server/mcp.ts) and
// `dayonpaper tool` (src/server/cli.ts) both call these; test/server.parity.test.ts calls them
// next to Python's.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, extname } from "node:path";
import { evaluate, type Stock } from "../logic/finance.js";
import { quoteFor } from "../logic/mood.js";
import { pyGet, pyItem, pyLen, pyOr, pyStrip, pyTruthy } from "../logic/py.js";
import { pyRound } from "../render/py.js";
import { checkEdition, editionJson } from "../schema.js";
import * as archive from "../core/archive.js";
import { build, outputDir } from "../core/build.js";
import { today } from "../core/clock.js";
import { load, QUOTE_STYLES, saveProfile, saveSettings, type Answers, type Config } from "../core/config.js";
import { explainPrintError, method as deliveryMethod, METHODS } from "../core/deliver.js";
import { pageImages } from "../core/pages.js";
import { listPrinters as lpList, printPdf } from "../core/printing.js";
import { errorMessage, expanduser, pyDumps } from "../core/py.js";
import { getQuotes as fetchQuotes } from "../core/quotes.js";
import { getHeadlines as fetchHeadlines, getWeather as fetchWeather } from "../core/sources.js";
import SCHEMA from "./edition-schema.json" with { type: "json" };
import { SPEC } from "./spec.js";
import * as dayPlan from "../dayplan/index.js"; // page three (optional)

export const INSTRUCTIONS =
  "Day on Paper builds a printable two-page morning newspaper. Call get_newspaper_spec and get_reader_profile first. " +
  "If the profile says first_paper, make today's paper right away without asking anything; offer its " +
  "questions only after the paper is delivered, and save the answers with save_reader_profile. " +
  "gather news, today's calendar and birthdays with your own tools, call get_quotes for prices and rule flags, " +
  "then call render_newspaper, then print_newspaper if the reader wants it printed. Fix any validation errors it returns and retry.";

export const DESCRIPTIONS = {
  get_newspaper_spec: "Rules and limits for today's edition. Call this before gathering content.",
  get_reader_profile: [
    "The reader's saved preferences: name, city, news interests, puzzle choices, quote style, holdings",
    "(if finance is enabled) and people whose birthdays/anniversaries to track. Call this before writing",
    "the edition. If it returns first_paper, nothing is saved yet: make today's paper straight away with",
    "these defaults and ask nothing first. Once it's delivered, offer the `questions` (with the `privacy`",
    "line) and save the answers with save_reader_profile.",
  ].join("\n"),
  save_reader_profile: [
    "Save the reader's answers to the setup questions, so every paper uses them.",
    "`city` is how the reader would write it (e.g. \"Seattle, WA\"); look up its latitude, longitude and",
    "IANA time zone yourself. `puzzles`: up to two of chess, riddle, sudoku, wordsearch.",
    "`quote_style`: funny, motivational or mix. Writes only to a file on this computer.",
    "Call it again with new answers when the reader wants to change them.",
  ].join("\n"),
  get_quotes: [
    "Real latest prices and daily % change, plus `flags` from the reader's own alert rules.",
    "Pass `quotes` into the edition's `markets` and `flags` into `market_flags` unchanged.",
    "Never add buy/sell advice of your own.",
  ].join("\n"),
  render_newspaper: [
    "Validate the edition JSON, generate today's puzzles, and write a 2-page HTML + PDF.",
    "Returns file paths, or a list of validation errors to fix and retry.",
  ].join("\n"),
  get_headlines: [
    "Recent headlines from RSS feeds ({section: url}); defaults to a balanced set of major outlets.",
    "Use when you have no web search, or to ground news bites in real sources.",
  ].join("\n"),
  get_weather: [
    "Today's forecast plus what to carry (umbrella / jacket / coat / sunglasses).",
    "Pass the result into the edition's `weather` unchanged.",
  ].join("\n"),
  get_daily_quote: [
    "A verified public-domain quote for how the reader felt yesterday",
    "(great, good, meh, tired, stressed), in the reader's quote style (funny, motivational or mix;",
    "leave empty to use their saved style). Pass it into the edition's `quote` unchanged.",
  ].join("\n"),
  print_newspaper: [
    "Print a rendered edition (the pdf_path returned by render_newspaper). Two-sided by default,",
    "so the paper comes out as one sheet. Leave printer empty for the system default.",
    "If it fails, call show_newspaper so the reader still gets today's paper, and tell them the `hint`.",
  ].join("\n"),
  show_newspaper: [
    "Show today's paper in the chat: both pages as images, plus where the PDF is saved.",
    "Use it when the reader's delivery is \"chat\" or \"both\", or whenever printing fails.",
  ].join("\n"),
  save_delivery_preference: [
    "Save how the reader wants their paper: \"print\", \"chat\" (shown here in the chat) or \"both\".",
    "Optionally save a printer name from list_printers.",
  ].join("\n"),
  list_printers: "Printers available on this computer and the system default.",
  save_day_plan_preference: dayPlan.DESCRIPTION, // page three (optional); not in the Python server
} as const;

/** Tools the TypeScript server has and the Python one doesn't; the parity tests leave them out. */
export const TS_ONLY_TOOLS = ["save_day_plan_preference"] as const;

export const SETUP_QUESTIONS = [
  "What's your name?",
  "Where do you live? We use it for your local news and weather.",
  "What are your interests? You can be as general or as specific as you like (for example football, music, science).",
  "Which puzzles do you like? Pick up to two: chess, riddles, sudoku, word search.",
  "What kind of quotes do you prefer: funny, motivational, or a mix?",
];
export const PRIVACY = "Day on Paper has no server and collects nothing. Your answers are saved in a file on your own " +
  "computer (~/.dayonpaper/config.toml), each day's paper is kept in ~/DayOnPaper/archive on the " +
  "same computer, and your calendar is read through your own tools.";
export const FIRST_PAPER_NEXT = "Make today's paper now, without asking the reader anything first: the first paper should " +
  "arrive within a minute. Use their name and city only if they already said them in this chat. " +
  "After it's delivered, offer once to make it theirs with five quick questions (about two " +
  "minutes), and later a daily print time (about a minute).";
export const PUZZLE_NAMES: Record<string, string> = { chess: "chess", riddle: "riddle", riddles: "riddle", sudoku: "sudoku",
  sudokus: "sudoku", "word search": "wordsearch", "word searches": "wordsearch",
  wordsearch: "wordsearch", wordsearches: "wordsearch" };

type Json = Record<string, unknown>;

/** _cfg: the reader's settings, or null when there are none (or they can't be read). */
function cfg(): Config | null {
  try {
    return load();
  } catch {
    return null;
  }
}

// ---- the tools -----------------------------------------------------------------------------------

export function getNewspaperSpec(): string {
  const extra = dayPlan.enabled() ? dayPlan.SPEC_ADDENDUM : ""; // page three (optional)
  return SPEC + extra + "\n\nJSON schema:\n" + pyDumps(SCHEMA, { ascii: false });
}

export function getReaderProfile(): Json {
  const c = cfg();
  if (!c) {
    return { first_paper: true, reader: null, city: null, interests: [], news_tone: "fun",
      quote_style: "mix", finance_enabled: false, tickers: [], puzzles: ["chess", "riddle"],
      delivery: "both", people: [],
      next: FIRST_PAPER_NEXT, questions: SETUP_QUESTIONS, privacy: PRIVACY };
  }
  const finance = pyTruthy(pyGet(c.finance, "enabled"));
  return {
    reader: c.reader, city: c.city, interests: pyGet(c.news, "interests", []),
    news_tone: pyGet(c.news, "tone", "fun"),
    quote_style: pyGet(c.fun, "quote_style", "mix"),
    finance_enabled: finance,
    tickers: finance ? (pyGet(c.finance, "stocks", []) as unknown[]).map((s) => pyItem(s, "symbol")) : [],
    puzzles: pyGet(c.puzzles, "prefer", ["chess", "riddle"]),
    delivery: deliveryMethod(c),
    people: c.people.map((p) => Object.fromEntries(["name", "relation", "birthday", "anniversary", "likes"].map((k) => [k, pyGet(p, k)]))),
  };
}

/** ZoneInfo(name) succeeds: an IANA time zone this computer knows. */
function knownZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

export interface ProfileArgs {
  name: string; city: string; latitude: number; longitude: number; interests: string[];
  puzzles: string[]; quote_style: string; timezone?: string; fahrenheit?: boolean | null;
}

export function saveReaderProfile(a: ProfileArgs): Json {
  const problems: string[] = [];
  const name = pyStrip(a.name || ""), city = pyStrip(a.city || "");
  const { latitude, longitude } = a;
  if (!name || pyLen(name) > 40) problems.push("name: give the reader's name, 40 characters at most");
  if (!city || pyLen(city) > 60) problems.push("city: give the reader's city, 60 characters at most");
  if (!(-90 <= latitude && latitude <= 90 && -180 <= longitude && longitude <= 180)) {
    problems.push("latitude/longitude: out of range; look up the city's coordinates");
  }
  const interests = (a.interests || []).filter((i) => i && pyStrip(i)).map(pyStrip);
  if (!(interests.length >= 1 && interests.length <= 8) || interests.some((i) => pyLen(i) > 40)) {
    problems.push("interests: 1 to 8 interests, 40 characters each at most");
  }
  const said = pyStrip(a.quote_style || "").toLowerCase();
  const style = QUOTE_STYLES.find((s) => said.startsWith(s) || said.includes(s)) ?? null;
  if (!style) problems.push("quote_style: one of funny, motivational, mix");
  const timezone = a.timezone ?? "";
  if (timezone && !knownZone(timezone)) problems.push("timezone: use an IANA name such as America/Los_Angeles");
  if (problems.length) return { ok: false, errors: problems };
  const chosen: string[] = [], unavailable: string[] = [];
  for (const p of a.puzzles || []) {
    const k = PUZZLE_NAMES[pyStrip(p).toLowerCase()];
    if (k && !chosen.includes(k)) chosen.push(k);
    else if (!k) unavailable.push(p);
  }
  const answers: Answers = { reader: name, city, latitude: pyRound(latitude, 4), longitude: pyRound(longitude, 4),
    interests, quote_style: style! };
  if (chosen.length) answers.puzzles = chosen.slice(0, 2);
  if (timezone) answers.timezone = timezone;
  if (a.fahrenheit !== undefined && a.fahrenheit !== null) answers.fahrenheit = a.fahrenheit;
  let path: string;
  try {
    path = saveProfile(answers);
  } catch (e) {
    return { ok: false, errors: [(e as Error).message] };
  }
  const profile = getReaderProfile();
  const out: Json = { ok: true, saved_to: path, profile, privacy: PRIVACY };
  if (unavailable.length) {
    out.not_available = unavailable;
    out.note = "These puzzles aren't in Day on Paper yet: " + unavailable.join(", ") +
      ". Tell the reader, and that it prints " + (profile.puzzles as string[]).join(" and ") + " for now.";
  }
  if (chosen.length > 2) {
    out.note = pyStrip(((out.note as string | undefined) ?? "") + " Only two puzzles fit, so it kept " + chosen.slice(0, 2).join(" and ") + ".");
  }
  return out;
}

export async function getQuotes(a: { symbols?: string[] | null } = {}): Promise<Json> {
  const c = cfg();
  const stocks = (c && pyTruthy(pyGet(c.finance, "enabled")) ? pyGet(c.finance, "stocks", []) : []) as Stock[];
  let symbols: string[] = a.symbols ?? [];
  if (!symbols.length) symbols = stocks.map((s) => pyItem(s, "symbol") as string);
  if (!symbols.length) symbols = (process.env.DAYONPAPER_TICKERS ?? "").split(",").filter(Boolean);
  const q = await fetchQuotes(symbols);
  const shares = new Map(stocks.map((s) => [String(pyItem(s, "symbol")).toUpperCase(), pyGet(s, "shares")]));
  const quotes = q.quotes as unknown as Json[];
  for (const x of quotes) {
    const n = shares.get(x.symbol as string);
    if (pyTruthy(n)) x.shares = n;
  }
  const flags = evaluate(q.quotes, stocks, (c ? c.finance : {}) as never);
  return { quotes, errors: q.errors, flags };
}

export async function renderNewspaper(a: { edition: unknown; model_label?: string }): Promise<Json> {
  const checked = checkEdition(a.edition);
  if (!checked.ok) {
    // pydantic writes its own rules' messages as "Value error, ..."
    return { ok: false, errors: checked.errors.map((e) => ({ field: e.field, problem: e.custom ? `Value error, ${e.problem}` : e.problem })) };
  }
  const e = checked.edition;
  const p3 = dayPlan.pageThree(a.edition, e); // page three (optional): null unless DAYONPAPER_DAY_PLAN=1
  if (p3 && !p3.ok) return { ok: false, errors: p3.errors };
  const c = cfg();
  const label = a.model_label || "assistant";
  const result: Json = { ...(await build(e, label, null,
    c ? (pyGet(c.puzzles, "prefer") as string[] | null) : null,
    c ? (pyGet(c.puzzles, "chess_source", "builtin") as string) : "builtin", p3)) };
  const maxPages = p3 ? 3 : 2; // page three (optional)
  if (pyTruthy(result.pages) && (result.pages as number) > maxPages) {
    result.warning = `Rendered ${result.pages as number} pages; shorten news summaries or drop a meeting and re-render.`;
  }
  if (p3 && p3.unplaced) result.day_plan_note = `${p3.unplaced} task(s) didn't fit and are listed on page three.`; // page three (optional)
  if (archive.enabled(c)) { // one folder per day; re-rendering replaces that day's copy
    try {
      result.archive = archive.save(editionJson(e), result, label);
    } catch (err) {
      result.archive_error = `The paper is fine, but a copy couldn't be kept in the archive: ${errorMessage(err)}`;
    }
  }
  delete result.puzzles; // answers stay on paper and in the archive, not in the chat
  return { ok: true, ...result };
}

export function getHeadlines(a: { feeds?: Record<string, string> | null } = {}): Promise<Json> {
  return fetchHeadlines(a.feeds ?? null) as unknown as Promise<Json>;
}

export async function getWeather(a: { latitude: number; longitude: number; fahrenheit?: boolean }): Promise<Json> {
  return ((await fetchWeather(a.latitude, a.longitude, a.fahrenheit ?? true)) as unknown as Json | null) ?? { summary: "unavailable" };
}

export function getDailyQuote(a: { mood?: string; style?: string } = {}): Json {
  let style = a.style ?? "";
  if (!style) {
    const c = cfg();
    style = c ? (pyGet(c.fun, "quote_style", "mix") as string) : "mix";
  }
  return quoteFor(a.mood ?? "good", today(), style) as unknown as Json;
}

/** _edition_path: the PDF, if it is a rendered edition in the output folder. */
function editionPath(pdfPath: string): string | null {
  const out = realpathSync(outputDir()); // made if missing, as in Python
  const p = expanduser(pdfPath);
  if (!existsSync(p)) return null;
  const real = realpathSync(p);
  if (dirname(real) !== out || extname(real) !== ".pdf") return null;
  return real;
}

export async function printNewspaper(a: { pdf_path: string; printer?: string; duplex?: boolean }): Promise<Json> {
  const p = editionPath(a.pdf_path);
  if (!p) return { ok: false, error: "Only editions in the output folder can be printed." };
  const c = cfg();
  const printer = a.printer || ((c ? pyGet(c.printer, "name") : "") || "") as string;
  const r: Json = { ...(await printPdf(p, printer || null, a.duplex ?? true)) };
  if (!r.ok) {
    r.hint = explainPrintError((r.error as string) ?? "");
    r.next = "Call show_newspaper with the same pdf_path so the reader gets the paper in the chat.";
  }
  return r;
}

export interface Shown { note: string; images: Buffer[] }

export async function showNewspaper(a: { pdf_path: string }): Promise<string | Shown> {
  const p = editionPath(a.pdf_path);
  if (!p) return "That isn't an edition in the Day on Paper folder. Render the paper first.";
  const images = await pageImages(readFileSync(p));
  const note = `Here's today's Day on Paper (${images.length} pages). The PDF is saved at ${p}; ` +
    "open it to print or share it.";
  return { note, images };
}

export function saveDeliveryPreference(a: { method: string; printer?: string }): Json {
  const m = pyStrip(a.method.toLowerCase());
  if (!(METHODS as readonly string[]).includes(m)) return { ok: false, error: `method must be one of: ${METHODS.join(", ")}` };
  const changes: Record<string, string> = { "delivery.method": m };
  if (a.printer) changes["printer.name"] = a.printer;
  const path = saveSettings(changes);
  return { ok: true, saved_to: path, delivery: m, printer: a.printer || null };
}

export function listPrinters(): Promise<Json> {
  return lpList() as unknown as Promise<Json>;
}

// ---- the list --------------------------------------------------------------------------------------

/** A parameter as Python's signature has it: its name, and its default if it has one. */
export interface Param { name: string; default?: unknown }

export interface Tool {
  description: string;
  params: Param[];
  call: (args: Json) => unknown;
}

const req = (name: string): Param => ({ name });
const opt = (name: string, dflt: unknown): Param => ({ name, default: dflt });

/** server.TOOLS: every tool, in Python's order, then the TypeScript-only ones. */
export const TOOLS: Record<keyof typeof DESCRIPTIONS, Tool> = {
  get_newspaper_spec: { description: DESCRIPTIONS.get_newspaper_spec, params: [], call: () => getNewspaperSpec() },
  get_reader_profile: { description: DESCRIPTIONS.get_reader_profile, params: [], call: () => getReaderProfile() },
  save_reader_profile: {
    description: DESCRIPTIONS.save_reader_profile,
    params: [req("name"), req("city"), req("latitude"), req("longitude"), req("interests"), req("puzzles"), req("quote_style"),
      opt("timezone", ""), opt("fahrenheit", null)],
    call: (a) => saveReaderProfile(a as unknown as ProfileArgs),
  },
  get_quotes: { description: DESCRIPTIONS.get_quotes, params: [opt("symbols", null)], call: (a) => getQuotes(a as never) },
  render_newspaper: { description: DESCRIPTIONS.render_newspaper, params: [req("edition"), opt("model_label", "")], call: (a) => renderNewspaper(a as never) },
  get_headlines: { description: DESCRIPTIONS.get_headlines, params: [opt("feeds", null)], call: (a) => getHeadlines(a as never) },
  get_weather: { description: DESCRIPTIONS.get_weather, params: [req("latitude"), req("longitude"), opt("fahrenheit", true)], call: (a) => getWeather(a as never) },
  get_daily_quote: { description: DESCRIPTIONS.get_daily_quote, params: [opt("mood", "good"), opt("style", "")], call: (a) => getDailyQuote(a as never) },
  print_newspaper: { description: DESCRIPTIONS.print_newspaper, params: [req("pdf_path"), opt("printer", ""), opt("duplex", true)], call: (a) => printNewspaper(a as never) },
  show_newspaper: { description: DESCRIPTIONS.show_newspaper, params: [req("pdf_path")], call: (a) => showNewspaper(a as never) },
  save_delivery_preference: { description: DESCRIPTIONS.save_delivery_preference, params: [req("method"), opt("printer", "")], call: (a) => saveDeliveryPreference(a as never) },
  list_printers: { description: DESCRIPTIONS.list_printers, params: [], call: () => listPrinters() },
  save_day_plan_preference: { description: DESCRIPTIONS.save_day_plan_preference, params: [req("enabled"), opt("bedtime", "")],
    call: (a) => dayPlan.savePreference(a as never) },
};

export type ToolName = keyof typeof TOOLS;

/** Python's TypeError for a call with keyword arguments the function doesn't take, or without ones it needs. */
export function checkArgs(name: string, args: Json): string | null {
  const tool = TOOLS[name as ToolName];
  const known = new Set(tool.params.map((p) => p.name));
  const extra = Object.keys(args).find((k) => !known.has(k));
  if (extra !== undefined) return `${name}() got an unexpected keyword argument '${extra}'`;
  const missing = tool.params.filter((p) => !("default" in p) && !(p.name in args)).map((p) => `'${p.name}'`);
  if (!missing.length) return null;
  const list = missing.length === 1 ? missing[0]! : missing.length === 2 ? missing.join(" and ")
    : `${missing.slice(0, -1).join(", ")}, and ${missing[missing.length - 1]}`;
  return `${name}() missing ${missing.length} required positional argument${missing.length === 1 ? "" : "s"}: ${list}`;
}
