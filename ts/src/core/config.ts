// The reader's settings in ~/.dayonpaper/config.toml: ported from dayonpaper/config.py. The same
// file, the same sample, the same defaults and the same edits, which keep comments and everything
// else in the file (test/core.parity.test.ts checks the edits against Python's).
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { parse as parseToml, TomlDate } from "smol-toml";
import { PyError, pyFloat } from "../render/py.js";
import { pyStrip, pyTypeName } from "../logic/py.js";
import { expanduser, pyDumps, pySplitlines, readText } from "./py.js";

/** ~/.dayonpaper, read from HOME when asked, like Path.home() / ".dayonpaper". */
export const dopHome = () => join(homedir(), ".dayonpaper");
/** ~/.dayonpaper/config.toml */
export const configPath = () => join(dopHome(), "config.toml");

// generated from dayonpaper/config.py's TEMPLATE, one line per entry
export const TEMPLATE = [
  "# Day on Paper configuration",
  "reader = \"Alex\"",
  "city = \"Seattle\"",
  "latitude = 47.61",
  "longitude = -122.33",
  "timezone = \"America/Los_Angeles\"",
  "fahrenheit = true",
  "output_dir = \"~/DayOnPaper\"",
  "",
  "[model]",
  "provider = \"ollama\"            # \"ollama\" (local), \"claude\" (needs ANTHROPIC_API_KEY), or \"demo\" (no model)",
  "name = \"gemma4:e4b\"            # e.g. gemma4:26b or qwen3.8:27b if you have 24GB+ RAM",
  "ollama_url = \"http://localhost:11434\"",
  "num_ctx = 16384",
  "",
  "[news]",
  "interests = [\"space\", \"science\", \"animals\", \"food\"]   # each becomes a news feed; stories are ranked by these",
  "tone = \"fun\"                   # \"fun\" = quirky, uplifting, surprising stories first; \"serious\" = classic news",
  "# local_feeds = [\"https://www.seattletimes.com/feed/\"]   # optional, added to a Google News search for your city",
  "",
  "[finance]",
  "enabled = false                # set true to show your stocks",
  "big_move_pct = 5               # flag a holding that moves this much in a day",
  "max_weight_pct = 30            # flag a holding above this share of your tracked value",
  "",
  "[[finance.stocks]]",
  "symbol = \"AMZN\"",
  "shares = 10",
  "# buy_below = 210              # your own price alerts (the paper never gives advice)",
  "# sell_above = 260",
  "",
  "[[finance.stocks]]",
  "symbol = \"NVDA\"",
  "shares = 5",
  "",
  "[[people]]                     # birthdays & anniversaries: \"YYYY-MM-DD\" (shows age) or \"MM-DD\"",
  "name = \"Mom\"",
  "relation = \"mother\"",
  "birthday = \"03-14\"",
  "likes = \"gardening, mystery novels, good coffee\"",
  "",
  "# [[people]]",
  "# name = \"Sam & Jordan\"",
  "# relation = \"friends\"",
  "# anniversary = \"2018-12-20\"",
  "# likes = \"board games, hiking\"",
  "",
  "[puzzles]",
  "prefer = [\"chess\", \"riddle\"]   # pick two: chess, riddle, sudoku, wordsearch",
  "chess_source = \"builtin\"       # or \"lichess\" for Lichess's daily puzzle (needs internet)",
  "",
  "[fun]",
  "quote = true                   # a quote picked for how yesterday felt (`dayonpaper mood tired`)",
  "quote_style = \"mix\"            # funny, motivational, or mix",
  "poem = \"haiku\"                 # \"haiku\", \"poem\", or \"off\"",
  "",
  "[calendar]",
  "enabled = true",
  "command = \"npx\"",
  "args = [\"-y\", \"@cocal/google-calendar-mcp\"]",
  "credentials = \"~/.dayonpaper/gcp-oauth.keys.json\"",
  "calendars = [\"primary\"]",
  "contact_birthdays = true       # also read Google Contacts birthdays",
  "skip_keywords = [\"focus\", \"lunch\", \"ooo\", \"out of office\", \"block\", \"commute\", \"gym\", \"hold\"]",
  "",
  "[delivery]",
  "method = \"both\"                # \"both\" = print and show in the chat, \"chat\" = chat only, \"print\" = print only",
  "                               # (if printing fails, the paper is shown in the chat, or opened on screen, instead)",
  "",
  "[archive]",
  "enabled = true                 # keep every paper in <output_dir>/archive/YEAR/YYYY-MM-DD/ (files on this computer only)",
  "",
  "[printer]",
  "enabled = true",
  "name = \"\"                      # empty = system default; see `dayonpaper printers`",
  "duplex = true",
].join("\n") + "\n";

/** The Config dataclass: every field, with Python's defaults. */
export interface Config {
  reader: unknown;
  city: unknown;
  latitude: unknown;
  longitude: unknown;
  timezone: unknown;
  fahrenheit: unknown;
  output_dir: unknown;
  model: Record<string, unknown>;
  news: Record<string, unknown>;
  finance: Record<string, unknown>;
  people: Record<string, unknown>[];
  puzzles: Record<string, unknown>;
  fun: Record<string, unknown>;
  calendar: Record<string, unknown>;
  printer: Record<string, unknown>;
  delivery: Record<string, unknown>;
  archive: Record<string, unknown>;
}

export function defaults(): Config {
  return {
    reader: null,
    city: null,
    latitude: null,
    longitude: null,
    timezone: "America/Los_Angeles",
    fahrenheit: true,
    output_dir: "~/DayOnPaper",
    model: { provider: "demo" },
    news: {},
    finance: { enabled: false },
    people: [],
    puzzles: { prefer: ["chess", "riddle"] },
    fun: { quote: true, quote_style: "mix", poem: "haiku" },
    calendar: { enabled: false },
    printer: { enabled: false },
    delivery: { method: "both" },
    archive: { enabled: true },
  };
}

/** Config.out: the output folder with ~ expanded. */
export const outDir = (c: Config) => expanduser(String(c.output_dir));

/** A TOML date or time as Python's tomllib hands it to json: date.isoformat() for a date. */
function plain(v: unknown): unknown {
  if (v instanceof TomlDate) return v.toISOString();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

/** tomllib.loads, with the result as plain JSON values. */
export function loadsToml(text: string): Record<string, unknown> {
  return plain(parseToml(text)) as Record<string, unknown>;
}

export class ConfigMissing extends Error {}

/** load: the settings in config.toml. Unknown top-level keys are ignored, and a section given
 * replaces that section's defaults whole, as Config(**known) does in Python. */
export function load(path = configPath()): Config {
  if (!existsSync(path)) throw new ConfigMissing(`No config at ${path}. Run \`dayonpaper init\` first.`);
  const data = loadsToml(readText(path));
  const c = defaults() as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(data)) if (Object.prototype.hasOwnProperty.call(c, k)) c[k] = v;
  return c as unknown as Config;
}

/** init: write the sample config.toml, unless there is one already (or force). */
export function init(path = configPath(), force = false): string {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path) && !force) return path;
  writeFileSync(path, TEMPLATE);
  return path;
}

// ---- saving setup answers ------------------------------------------------------------------------

export const QUOTE_STYLES = ["funny", "motivational", "mix"] as const;

/** A number that Python holds as a float, so it is saved as 47.0, not 47. */
export class PyFloat {
  constructor(readonly value: number) {}
}

export type TomlValue = string | number | boolean | PyFloat | TomlValue[];

/** _toml_value: a TOML literal for the simple values setup saves (JSON strings are TOML strings). */
export function tomlValue(v: TomlValue | unknown): string {
  if (typeof v === "boolean") return v ? "true" : "false";
  if (v instanceof PyFloat) return pyFloat(v.value);
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : pyFloat(v);
  if (typeof v === "string") return pyDumps(v);
  if (Array.isArray(v)) return "[" + v.map(tomlValue).join(", ") + "]";
  throw new PyError("TypeError", `can't save ${pyTypeName(v)} to config`);
}

const SECTION = /^\s*\[\[?\s*([A-Za-z0-9_.\-]+)\s*\]\]?\s*(#.*)?$/;

/** _section_of: the name in a [section] or [[array]] header line, or null. */
export function sectionOf(line: string): string | null {
  const m = SECTION.exec(line);
  return m ? m[1]! : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\\-/]/g, "\\$&");

/**
 * set_values: set keys in a TOML file's text, keeping its comments and everything else. `changes`
 * maps "key" (top level) or "section.key" to a value. Only single-line values are replaced; the
 * caller checks the result still parses.
 */
export function setValues(text: string, changes: Record<string, TomlValue>): string {
  const lines = pySplitlines(text);
  for (const [dotted, value] of Object.entries(changes)) {
    const cut = dotted.lastIndexOf(".");
    const section = cut >= 0 && cut > 0 ? dotted.slice(0, cut) : null;
    const key = cut >= 0 ? dotted.slice(cut + 1) : dotted;
    const fresh = `${key} = ${tomlValue(value)}`;
    let current: string | null = null;
    let start: number | null = section === null ? 0 : null;
    let found = false;
    const keyLine = new RegExp(`^\\s*${escapeRe(key)}\\s*=`);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const s = sectionOf(line);
      if (s !== null) {
        current = s;
        if (s === section && start === null) start = i + 1;
        continue;
      }
      if (current === section && keyLine.test(line)) {
        const comment = /(\s+#[^"'\]]*)$/.exec(line); // keep a trailing comment
        lines[i] = fresh + (comment ? comment[1]! : "");
        found = true;
        break;
      }
    }
    if (found) continue;
    if (section === null) {
      let first = lines.findIndex((l) => sectionOf(l) !== null);
      if (first < 0) first = lines.length;
      while (first > 0 && !pyStrip(lines[first - 1]!)) first--;
      lines.splice(first, 0, fresh);
    } else if (start === null) {
      lines.push("", `[${section}]`, fresh);
    } else {
      lines.splice(start, 0, fresh);
    }
  }
  return lines.join("\n") + "\n";
}

const bak = (path: string) => join(dirname(path), basename(path) + ".bak");

/** save_settings: set a few dotted keys (e.g. {"delivery.method": "chat"}), keeping everything else. */
export function saveSettings(changes: Record<string, TomlValue>, path = configPath()): string {
  mkdirSync(dirname(path), { recursive: true });
  const exists = existsSync(path);
  const old = exists ? readText(path) : "# Day on Paper settings. This file stays on your computer. Day on Paper has no server.\n";
  if (exists) writeFileSync(bak(path), old);
  const fresh = setValues(old, changes);
  loadsToml(fresh); // never write a file that won't load
  writeFileSync(path, fresh);
  return path;
}

function same(a: unknown, b: unknown): boolean {
  if (a instanceof PyFloat) return same(a.value, b);
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  return a === b;
}

export interface Answers {
  reader?: string; city?: string; latitude?: number; longitude?: number; timezone?: string;
  fahrenheit?: boolean; interests?: string[]; puzzles?: string[]; quote_style?: string;
}

/**
 * save_profile: save the setup questionnaire's answers. Creates a small config if there is none
 * (never the sample, whose example birthdays would print as real ones); an existing one keeps its
 * other settings and comments, and the old file is kept as config.toml.bak. Latitude and longitude
 * are floats, as Python has them.
 */
export function saveProfile(answers: Answers, path = configPath()): string {
  const changes: Record<string, TomlValue> = {};
  for (const k of ["reader", "city", "latitude", "longitude", "timezone", "fahrenheit"] as const) {
    const v = answers[k];
    if (v !== undefined && v !== null) changes[k] = k === "latitude" || k === "longitude" ? new PyFloat(v as number) : v;
  }
  if (answers.interests != null) changes["news.interests"] = [...answers.interests];
  if (answers.puzzles != null) changes["puzzles.prefer"] = [...answers.puzzles];
  if (answers.quote_style != null) changes["fun.quote_style"] = answers.quote_style;
  mkdirSync(dirname(path), { recursive: true });
  let old: string;
  if (existsSync(path)) {
    old = readText(path);
    writeFileSync(bak(path), old);
  } else {
    old = "# Day on Paper settings, saved from your setup answers.\n# This file stays on your computer. Day on Paper has no server.\n";
  }
  const fresh = setValues(old, changes);
  const data = loadsToml(fresh); // never write a file that won't load
  for (const [dotted, value] of Object.entries(changes)) {
    let node: unknown = data;
    for (const part of dotted.split(".")) {
      node = node && typeof node === "object" && !Array.isArray(node) ? ((node as Record<string, unknown>)[part] ?? {}) : {};
    }
    if (!same(value, node)) throw new PyError("ValueError", `couldn't save ${dotted}; edit ${path} by hand`);
  }
  writeFileSync(path, fresh);
  return path;
}
