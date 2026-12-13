// The only place a model writes anything: news bites, meeting notes, gift ideas, a lead line and a
// poem. Ported from dayonpaper/writer.py, prompts word for word.
//
// Picking meetings, prices, market flags, dates, puzzles and layout is all done in code. The model
// gets small, single-purpose jobs with a JSON schema, which is what keeps a 4B local model
// reliable. Every job falls back to text made in code when the model fails, so the paper prints.
import HAIKU from "../../../dayonpaper/data/haiku.json" with { type: "json" };
import { cap, isHaiku } from "../logic/writer.js";
import { pyGet, pyIsAlpha, pyLen, pySplit, pyStrip, pyStripChars, pyTruthy } from "../logic/py.js";
import { PyError, pyStr, strftime, toordinal } from "../render/py.js";
import { checkEdition, MAX_LOCAL, MAX_WORLD, type Edition } from "../schema.js";
import { errorMessage, osError, pyDumps } from "../core/py.js";
import type { Headline } from "../core/sources.js";
import type { Planned } from "./calendar.js";
import { completeJson, type ModelConfig } from "./llm.js";
import { str } from "./repr.js";
import type { Occasion } from "../logic/occasions.js";

export type Log = (line: string) => void;
type Json = Record<string, unknown>;

const BITE = {
  type: "object", properties: {
    headline: { type: "string" }, summary: { type: "string" },
    source: { type: "string" }, topic: { type: "string" },
  },
  required: ["headline", "summary", "source", "topic"],
};

export const NEWS_SCHEMA = {
  type: "object", properties: {
    lead_note: { type: "string" },
    news_world: { type: "array", maxItems: MAX_WORLD, items: BITE },
    news_local: { type: "array", maxItems: MAX_LOCAL, items: BITE },
    puzzle_words: { type: "array", items: { type: "string" }, maxItems: 12 },
  },
  required: ["lead_note", "news_world", "news_local", "puzzle_words"],
};

export const NEWS_SYSTEM = `You are the editor of a two-page printed morning newspaper made for one reader.
Use ONLY facts in the provided items. Never add facts, numbers or quotes.
- news_world: up to ${MAX_WORLD} international/national bites. news_local: up to ${MAX_LOCAL} bites about the reader's city
  (only from items labelled Local). Every bite is a DIFFERENT story; merge duplicates.
- Rank by the reader's interests first, then by importance. Items labelled Interest/<topic> match an interest.
- headline: at most 10 words. summary: one or two sentences, at most 35 words. If an item has no
  description, the summary restates only what the headline says.
- source: the outlet name given. topic: a 1-2 word label, ideally one of the reader's interests.
- lead_note: one sentence, at most 25 words, on the day's biggest story for this reader.
- puzzle_words: 10 single words (4-10 letters) from your stories.`;

export const NOTES_SCHEMA = {
  type: "object", properties: {
    notes: {
      type: "array", items: {
        type: "object", properties: { id: { type: "string" }, note: { type: "string" } },
        required: ["id", "note"],
      },
    },
  },
  required: ["notes"],
};

export const NOTES_SYSTEM = `You prepare a busy professional for today's important meetings.
For each meeting write one note of at most 25 words: what it is for and the one thing to prepare,
using ONLY the invite details given. If there is no agenda, say so and suggest asking for one.
Never invent past discussions, decisions or names.`;

export const GIFT_SCHEMA = {
  type: "object", properties: {
    gifts: {
      type: "array", items: {
        type: "object", properties: { name: { type: "string" }, gift_idea: { type: "string" } },
        required: ["name", "gift_idea"],
      },
    },
  },
  required: ["gifts"],
};

export const GIFT_SYSTEM = `Suggest one thoughtful, specific gift per person, at most 14 words, based only on
what they like and the relationship. Practical and affordable unless it's a milestone. No brand names.`;

export const FUN_TONE = `
The reader wants a FUN paper. Favor delightful, quirky, surprising and uplifting stories (Fun/* and
Interest/* items: science wonders, animals, space, food, odd records, kind gestures) over heavy politics
and crime. Include at most 2 serious must-know stories. Headlines can be playful and witty, but every
fact must stay exactly as given. Never joke about tragedies.`;

const isDemo = (cfg: ModelConfig) => pyGet(cfg, "provider") === "demo";

/** The Python name of an error, as type(e).__name__. */
export function errorName(e: unknown): string {
  const os = osError(e);
  if (os) return os.name;
  if (e && typeof e === "object" && "pyType" in e) return (e as { pyType: string }).pyType;
  if (e instanceof Error) return e.name.split(".").at(-1)!;
  return "Exception";
}

/**
 * _ask: call the model; on any failure (model down, no key, timeout, bad JSON) log it and give
 * back null, so the caller falls back to the no-model text and the paper still prints.
 */
async function ask(cfg: ModelConfig, system: string, user: string, schema: unknown, log: Log, what: string): Promise<unknown> {
  try {
    return await completeJson(cfg, system, user, schema);
  } catch (e) {
    log(`  ! model failed on ${what} (${errorName(e)}: ${Array.from(errorMessage(e)).slice(0, 120).join("")}); using the no-model fallback`);
    return null;
  }
}

/** `out.get(k, d)` on what the model sent, which has to be a JSON object. */
const get = (out: unknown, k: string, d: unknown = null) => pyGet(out, k, d);

// ---- news ----------------------------------------------------------------------------------------

export interface News { lead_note: unknown; news_world: unknown; news_local: unknown; puzzle_words: unknown }

const startsWithAny = (s: string, prefixes: string[]) => prefixes.some((p) => s.startsWith(p));

/** _demo_news: the news without a model, straight from the headlines, interests first. */
export function demoNews(headlines: readonly Headline[], _interests: readonly string[] = []): Json {
  const bite = (h: Headline) => {
    const last = h.section.split("/").at(-1)!;
    const topic = startsWithAny(h.section, ["Interest/", "Fun/"]) ? last : last.split("International").join("World");
    return { headline: cap(h.title, 10), summary: cap(h.description || h.title, 35), source: h.source, topic };
  };
  const seen = new Set<string>();
  const world: Json[] = [], local: Json[] = [];
  const ranked = headlines.map((h, i) => [h, i] as const)
    .sort(([a, i], [b, j]) => Number(!startsWithAny(a.section, ["Interest/", "Fun/"])) - Number(!startsWithAny(b.section, ["Interest/", "Fun/"])) || i - j)
    .map(([h]) => h);
  for (const h of ranked) {
    const key = Array.from(h.title.toLowerCase()).slice(0, 40).join("");
    if (seen.has(key)) continue;
    seen.add(key);
    if (h.section.startsWith("Local/") && local.length < MAX_LOCAL) local.push(bite(h));
    else if (!h.section.startsWith("Local/") && world.length < MAX_WORLD) world.push(bite(h));
  }
  const words: string[] = [];
  for (const h of headlines) {
    for (const w of pySplit(h.title)) {
      const u = pyStripChars(w, ".,:;'\"").toUpperCase();
      const n = pyLen(u);
      if (n >= 5 && n <= 10 && Array.from(u).every(pyIsAlpha) && !words.includes(u)) words.push(u);
    }
  }
  return { lead_note: null, news_world: world, news_local: local, puzzle_words: words.slice(0, 10) };
}

/** write_news: the day's bites, ranked by the reader's interests, or demoNews when there is no model. */
export async function writeNews(cfg: ModelConfig, headlines: readonly Headline[], interests: readonly string[],
  city: unknown, tone: unknown = "fun", log: Log = console.log): Promise<unknown> {
  if (isDemo(cfg) || headlines.length === 0) return demoNews(headlines, interests);
  const items = headlines.slice(0, 60).map((h, i) =>
    `[${i + 1}] (${h.section} · ${h.source}) ${h.title}` + (h.description ? ` — ${h.description}` : "")).join("\n");
  const user = `Reader's city: ${pyTruthy(city) ? pyStr(city) : "unknown"}\nReader's interests: ${interests.join(", ") || "general news"}\n\n` +
    `Today's items:\n${items}`;
  const out = await ask(cfg, NEWS_SYSTEM + (tone === "fun" ? FUN_TONE : ""), user, NEWS_SCHEMA, log, "the news");
  return out !== null ? out : demoNews(headlines, interests);
}

// ---- meeting notes -------------------------------------------------------------------------------

/** Python's `for x in v`: a list's items, a dict's keys, a string's letters; anything else raises. */
function iter(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") return Array.from(v);
  if (v && typeof v === "object") return Object.keys(v);
  const kind = v === null || v === undefined ? "NoneType" : typeof v === "boolean" ? "bool" : Number.isInteger(v) ? "int" : "float";
  throw new PyError("TypeError", `'${kind}' object is not iterable`);
}

export interface Meeting { start: string; end: string; title: string; important: boolean; with: unknown[]; note: unknown }

/** write_notes: a short note for each important meeting; times, titles and people come from the calendar. */
export async function writeNotes(cfg: ModelConfig, schedule: readonly Planned[], log: Log = console.log): Promise<Meeting[]> {
  const important = schedule.filter((e) => e.important);
  const notes = new Map<unknown, unknown>();
  if (important.length && !isDemo(cfg)) {
    const brief = important.map((e) => ({ id: e.id, time: e.start, title: e.title, with: e.with, location: e.location, invite_notes: e.description }));
    const r = await ask(cfg, NOTES_SYSTEM, pyDumps(brief, { indent: 1 }), NOTES_SCHEMA, log, "meeting notes");
    for (const n of iter(get(pyTruthy(r) ? r : {}, "notes", []))) notes.set(get(n, "id"), get(n, "note", ""));
  }
  // times, titles and attendees always come from the calendar, never the model
  return schedule.map((e) => {
    let note: unknown = "";
    if (e.important) {
      const n = notes.get(e.id);
      note = pyTruthy(n) ? n : e.description ? cap(e.description, 25) : "No agenda in the invite; ask for one.";
    }
    return { start: e.start, end: e.end, title: e.title, important: e.important, with: e.with, note };
  });
}

// ---- occasions -----------------------------------------------------------------------------------

export interface Gifted { name: string; kind: string; when: string; days_away: number; detail: unknown; gift_idea: unknown }

/** write_gifts: one gift idea for each person whose likes the reader saved. */
export async function writeGifts(cfg: ModelConfig, occasions: readonly Occasion[], log: Log = console.log): Promise<Gifted[]> {
  const want = occasions.filter((o) => pyTruthy(o.likes));
  const ideas = new Map<unknown, unknown>();
  if (want.length && !isDemo(cfg)) {
    const brief = want.map((o) => ({ name: o.name, occasion: o.kind, relation: o.relation ?? "", detail: o.detail ?? "", likes: o.likes }));
    const r = await ask(cfg, GIFT_SYSTEM, pyDumps(brief, { indent: 1 }), GIFT_SCHEMA, log, "gift ideas");
    for (const g of iter(get(pyTruthy(r) ? r : {}, "gifts", []))) ideas.set(get(g, "name"), get(g, "gift_idea", ""));
  }
  return occasions.map((o) => {
    const got = ideas.get(o.name);
    const idea = pyTruthy(got) ? got : pyTruthy(o.likes) ? `Something around what they love: ${str(o.likes)}.` : "";
    return { name: o.name, kind: o.kind, when: o.when, days_away: o.days_away, detail: o.detail ?? "", gift_idea: capAny(idea, 14) };
  });
}

/** _cap on whatever is there: text is trimmed to n words; None and "" come back as they are. */
function capAny(v: unknown, n: number): unknown {
  if (v === null || v === undefined || v === "") return v ?? null;
  if (typeof v !== "string") {
    if (!pyTruthy(v)) return v; // (0 or "").split() is [], so 0 and [] come back unchanged
    throw new PyError("AttributeError", `'${Array.isArray(v) ? "list" : typeof v === "object" ? "dict" : typeof v === "boolean" ? "bool" : Number.isInteger(v) ? "int" : "float"}' object has no attribute 'split'`);
  }
  return cap(v, n);
}

// ---- assemble + repair ---------------------------------------------------------------------------

export const POEM_MAX_WORDS = 10; // schema.Poem refuses longer lines
export const NEWS_KEYS = ["lead_note", "news_world", "news_local", "puzzle_words"] as const;

/** _fit: the last resort, every limit enforced in code so the paper always renders. */
export function fit(d: Json): Json {
  for (const [key, n] of [["news_world", MAX_WORLD], ["news_local", MAX_LOCAL]] as const) {
    const v = get(d, key);
    const list = (pyTruthy(v) ? v : []) as Json[];
    d[key] = list.slice(0, n);
    for (const b of d[key] as Json[]) {
      const h = capAny(get(b, "headline", ""), 10), s = capAny(get(b, "summary", ""), 35);
      b.headline = h;
      b.summary = s;
    }
  }
  for (const e of iter(get(d, "schedule", []))) (e as Json).note = capAny(get(e, "note", ""), 25);
  for (const o of iter(get(d, "occasions", []))) (o as Json).gift_idea = capAny(get(o, "gift_idea", ""), 14);
  if (pyTruthy(get(d, "lead_note"))) d.lead_note = capAny(d.lead_note, 25);
  const poem = get(d, "poem");
  if (poem && typeof poem === "object" && !Array.isArray(poem)) {
    (poem as Json).lines = iter(get(poem, "lines", [])).map((l) => capAny(l, POEM_MAX_WORDS));
  }
  return d;
}

/** pydantic's ValidationError, as it prints: the count, then each field and what is wrong with it. */
export class ValidationError extends Error {
  constructor(readonly problems: string[], lines: string[]) {
    super(`${problems.length} validation error${problems.length === 1 ? "" : "s"} for Edition\n${lines.join("\n")}`);
    this.name = "ValidationError";
  }
}

/**
 * pydantic's words for the commonest type errors, which the model reads in the "fix it" prompt:
 * a missing field, and a value that isn't a string, list or true/false. The rest keep zod's words.
 */
function pydanticWords(problem: string): string {
  const m = /^Invalid input: expected (\w+), received (\w+)$/.exec(problem);
  if (!m) return problem;
  if (m[2] === "undefined") return "Field required";
  return { string: "Input should be a valid string", array: "Input should be a valid list", boolean: "Input should be a valid boolean" }[m[1]!] ?? problem;
}

/** Edition.model_validate: the edition, or ValidationError with pydantic's "field: message" lines. */
export function validate(draft: unknown): Edition {
  const checked = checkEdition(draft);
  if (checked.ok) return checked.edition;
  const msg = (e: { problem: string; custom: boolean }) => (e.custom ? `Value error, ${e.problem}` : pydanticWords(e.problem));
  throw new ValidationError(checked.errors.map((e) => `${e.field}: ${msg(e)}`),
    checked.errors.flatMap((e) => [e.field, `  ${msg(e)}`]));
}

/** assemble: validate; on failure ask the model once to fix exactly the listed news fields; then fit in code. */
export async function assemble(cfg: ModelConfig, draft: Json, log: Log = console.log): Promise<Edition> {
  let problems: string[];
  try {
    return validate(draft);
  } catch (e) {
    if (!(e instanceof ValidationError)) throw e;
    problems = e.problems;
    log(`  validation: ${problems.length} issue(s); ` + (isDemo(cfg) ? "fitting" : "asking model to fix"));
  }
  const newsIssues = problems.filter((p) => NEWS_KEYS.some((k) => p.startsWith(k)));
  if (newsIssues.length && !isDemo(cfg)) {
    try {
      const fix = await completeJson(cfg, NEWS_SYSTEM,
        "Your previous answer broke these rules:\n- " + newsIssues.join("\n- ") +
        "\n\nPrevious answer:\n" + pyDumps(Object.fromEntries(NEWS_KEYS.map((k) => [k, get(draft, k)]))) +
        "\n\nReturn the corrected JSON.", NEWS_SCHEMA);
      const fixed = Object.fromEntries(NEWS_KEYS.map((k) => [k, get(fix, k, get(draft, k))]));
      draft = { ...draft, ...fixed };
      return validate(draft);
    } catch (e) {
      log(`  model fix failed (${e instanceof ValidationError ? "ValidationError" : errorName(e)}); fitting in code`);
    }
  }
  return validate(fit(draft));
}

// ---- poem ----------------------------------------------------------------------------------------

export const POEM_SCHEMA = {
  type: "object", properties: {
    title: { type: "string" }, lines: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 6 },
  },
  required: ["title", "lines"],
};

export interface PoemOut { kind: string; title: unknown; lines: string[] }

/** write_poem: an ORIGINAL haiku or short poem about the reader's day, or a bundled original. */
export async function writePoem(cfg: ModelConfig, day: string, kind: unknown, context: Json): Promise<PoemOut | null> {
  if (kind === "off") return null;
  if (!isDemo(cfg)) {
    const system = "You write one ORIGINAL, playful " + (kind === "haiku" ? "haiku: exactly 3 lines, 5-7-5 syllables"
      : "poem of 4 lines, gently rhyming, at most 9 words per line") +
      ", about the reader's day ahead. Concrete images from the details given; warm, a little funny, no clichés " +
      "like 'embrace the day'. Never quote or imitate a known poem. Title: 1-4 words.";
    for (let i = 0; i < 2; i++) {
      try {
        const out = await completeJson(cfg, system, pyDumps(context), POEM_SCHEMA);
        const lines: string[] = [];
        for (const l of iter(get(out, "lines", []))) {
          if (typeof l !== "string") throw new PyError("AttributeError", "object has no attribute 'strip'");
          if (pyStrip(l)) lines.push(pyStrip(l));
        }
        const short = lines.every((l) => pySplit(l).length <= POEM_MAX_WORDS);
        if (short && ((kind === "haiku" && isHaiku(lines)) || (kind === "poem" && lines.length >= 3 && lines.length <= 6))) {
          return { kind: kind as string, title: capAny(get(out, "title", ""), 4), lines };
        }
      } catch {
        break;
      }
    }
  }
  const bank = HAIKU as string[][];
  return { kind: "haiku", title: "", lines: bank[toordinal(day) % bank.length]! };
}

/** The date line the poem's context gives the model: "Sunday, December 13". */
export const poemDate = (day: string) => strftime(day, "%A, %B %-d");
