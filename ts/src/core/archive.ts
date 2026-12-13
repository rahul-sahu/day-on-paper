// Keep every paper: a plain-folder archive on this computer, ported from dayonpaper/archive.py.
//
//     <output folder>/archive/            (~/DayOnPaper/archive by default)
//       index.json                        every saved day, oldest first
//       2026/
//         2026-12-13/
//           paper.pdf                     the paper as printed (paper.html if no PDF engine was found)
//           edition.json                  everything on the paper, the day's puzzles, and each file's size and checksum
//
// Plain files only. Re-making a day's paper replaces that day's folder, and the index is rebuilt
// from the folders, so a day's folder can be deleted or copied by hand. Every file is written to a
// temporary name and renamed, so nothing is ever left half written. Format 2, as Python writes it
// (test/core.parity.test.ts compares the files).
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, sep } from "node:path";
import { pyCompare, pyGet, pyItem, pyOr, pyTruthy } from "../logic/py.js";
import { PyError } from "../render/py.js";
import { VERSION } from "../version.js";
import { utcSeconds } from "./clock.js";
import type { Config } from "./config.js";
import { dateFromIsoformat, expanduser, pyDumps } from "./py.js";

export const FORMAT = 2;        // edition.json: 2 adds "puzzles" (1 had none; readers accept both)
export const INDEX_FORMAT = 1;  // index.json is unchanged
export const INDEX = "index.json";
export const RECORD = "edition.json";
const OFF = new Set(["0", "off", "false", "no"]);

/** The archive folder inside an output folder. */
export const root = (outDir: string) => join(expanduser(outDir), "archive");

/** On unless [archive] enabled = false in config.toml, or DAYONPAPER_ARCHIVE=off. */
export function enabled(cfg?: Config | null): boolean {
  if (OFF.has((process.env.DAYONPAPER_ARCHIVE ?? "").trim().toLowerCase())) return false;
  const a = cfg ? pyOr(cfg.archive, {}) : {};
  return pyTruthy(pyGet(a, "enabled", true));
}

const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const tmp = (path: string) => join(dirname(path), `${basename(path)}.tmp`);

function writeJson(path: string, data: unknown): void {
  const t = tmp(path);
  writeFileSync(t, pyDumps(data, { indent: 2, ascii: false }), "utf-8");
  renameSync(t, path); // never leave a half-written file behind
}

function copy(src: string, dest: string): void {
  const t = tmp(dest);
  copyFileSync(src, t);
  renameSync(t, dest);
}

const posix = (p: string) => p.split(sep).join("/");

/** What render's build() returned, as far as the archive reads it. */
export interface Rendered { html_path?: string | null; pdf_path?: string | null; pages?: number | null; puzzles?: unknown[] | null }

export interface Kept { folder: string; file: string; papers_kept: number }

/**
 * save: keep this paper in the archive and return where it went. `edition` is the edition as
 * plain JSON (Python's model_dump(mode="json", by_alias=True)); `result` is what build() returned.
 * The archive goes next to the paper unless `outDir` says otherwise.
 */
export function save(edition: Record<string, unknown>, result: Rendered, modelLabel = "", outDir?: string | null): Kept {
  const day = dateFromIsoformat(String(edition.date));
  const pdf = result.pdf_path, html = result.html_path;
  const keep = pdf && existsSync(pdf) ? pdf : html && existsSync(html) ? html : null;
  if (keep === null) throw new PyError("FileNotFoundError", "nothing was rendered, so there is no paper to keep");
  const base = root(outDir ? outDir : dirname(keep));
  const folder = join(base, day.slice(0, 4), day);
  mkdirSync(folder, { recursive: true });

  const dest = join(folder, `paper${extname(keep)}`);
  copy(keep, dest);
  for (const name of readdirSync(folder)) { // a re-made paper replaces the earlier one, PDF or HTML
    const old = join(folder, name);
    if (name.startsWith("paper.") && old !== dest && !name.endsWith(".tmp")) unlinkSync(old);
  }
  const files = { [extname(dest).replace(/^\.+/, "")]: { name: `paper${extname(keep)}`, bytes: statSync(dest).size, sha256: sha256(dest) } };

  writeJson(join(folder, RECORD), {
    format: FORMAT,
    date: day,
    saved_at: utcSeconds(),
    app_version: VERSION,
    model: modelLabel,
    pages: result.pages ?? null,
    files,
    edition,
    puzzles: pyOr(result.puzzles ?? null, []),
  });
  const index = rebuildIndex(base);
  return { folder, file: dest, papers_kept: index.days.length };
}

export interface DaySummary { date: unknown; folder: string; file: unknown; pages: unknown; lead: unknown; saved_at: unknown }

/** list + list in Python: lists join, text joins, anything else is a TypeError. */
function concat(a: unknown, b: unknown): unknown[] {
  if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
  if (typeof a === "string" && typeof b === "string") return Array.from(a + b);
  throw new PyError("TypeError", "can only concatenate list (not \"str\") to list");
}

function summary(rec: unknown, folder: string, base: string): DaySummary {
  const e = pyOr(pyGet(rec, "edition"), {});
  let lead: unknown = "";
  for (const n of concat(pyOr(pyGet(e, "news_world"), []), pyOr(pyGet(e, "news_local"), []))) {
    if (n && typeof n === "object" && !Array.isArray(n) && pyTruthy(pyGet(n, "headline"))) {
      lead = pyGet(n, "headline");
      break;
    }
  }
  const files = pyOr(pyGet(rec, "files"), {});
  if (typeof files !== "object" || Array.isArray(files) || files === null) {
    throw new PyError("AttributeError", `'${Array.isArray(files) ? "list" : typeof files}' object has no attribute 'values'`);
  }
  const first = Object.values(files)[0];
  return {
    date: pyItem(rec, "date"),
    folder: posix(relative(base, folder)),
    file: first === undefined ? null : pyItem(first, "name"),
    pages: pyGet(rec, "pages"),
    lead,
    saved_at: pyGet(rec, "saved_at"),
  };
}

/** Each day folder's edition.json under a four-digit year folder, in the order Python's sorted(base.glob(...)) gives. */
function records(base: string): string[] {
  const out: [string, string][] = [];
  let years: string[] = [];
  try { years = readdirSync(base); } catch { return []; }
  for (const y of years) {
    if (!/^[0-9]{4}$/.test(y)) continue;
    let days: string[];
    try { days = readdirSync(join(base, y)); } catch { continue; } // not a folder
    for (const d of days) if (existsSync(join(base, y, d, RECORD))) out.push([y, d]);
  }
  out.sort(([a, b], [c, d]) => pyCompare(a, c) || pyCompare(b, d));
  return out.map(([y, d]) => join(base, y, d, RECORD));
}

const UTF8 = new TextDecoder("utf-8", { fatal: true });

export interface Index { format: number; updated_at: string; days: DaySummary[]; skipped: string[] }

/** rebuild_index: read every day's edition.json and write index.json. Folders that can't be read are listed under `skipped`. */
export function rebuildIndex(base: string): Index {
  const days: DaySummary[] = [], skipped: string[] = [];
  for (const recPath of records(base)) {
    const folder = dirname(recPath);
    try {
      const rec: unknown = JSON.parse(UTF8.decode(readFileSync(recPath)));
      dateFromIsoformat(pyItem(rec, "date"));
      days.push(summary(rec, folder, base));
    } catch (err) {
      // OSError, ValueError (bad JSON or text too), KeyError and TypeError mean "can't be read"; anything else is a bug
      if (err instanceof PyError && !["ValueError", "KeyError", "TypeError", "IndexError"].includes(err.pyType)) throw err;
      skipped.push(posix(relative(base, folder)));
    }
  }
  // Python's sort is stable, and so is this one
  days.sort((a, b) => pyCompare(String(a.date), String(b.date)));
  const index: Index = { format: INDEX_FORMAT, updated_at: utcSeconds(), days, skipped };
  mkdirSync(base, { recursive: true });
  writeJson(join(base, INDEX), index);
  return index;
}

/** days: saved days in date order, optionally for one year (what a year-end book would read). */
export function days(base: string, year?: number | null): DaySummary[] {
  if (!existsSync(join(base, INDEX))) {
    if (!existsSync(base)) return [];
    rebuildIndex(base);
  }
  const listed = (JSON.parse(readFileSync(join(base, INDEX), "utf-8")) as Index).days;
  return listed.filter((d) => year == null || String(d.date).startsWith(`${String(year).padStart(4, "0")}-`));
}

/** load: one day's full record (edition.json); format 1 records come back with "puzzles": []. */
export function load(base: string, day: string): Record<string, unknown> {
  const d = dateFromIsoformat(String(day));
  const rec = JSON.parse(readFileSync(join(base, d.slice(0, 4), d, RECORD), "utf-8")) as Record<string, unknown>;
  if (!("puzzles" in rec)) rec.puzzles = [];
  return rec;
}
