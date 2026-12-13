// The newspaper contract, ported from dayonpaper/schema.py.
//
// Any model (Claude, ChatGPT, Gemini, or a local model) fills this schema. Limits are enforced
// here, not in prompts, so every model produces a paper that fits on two pages.
//
// Parity with Python is checked by test/schema.parity.test.ts, which feeds the same inputs to
// pydantic and to this file. Pydantic's "lax mode" accepts more than plain JSON types (numbers
// as strings, "yes" for true, midnight datetimes for dates), so the helpers below copy those
// rules, because models do send such values and Python accepts them today.
import { z } from "zod";
import { PyFloat } from "./render/py.js";

export const MAX_WORLD = 8;
export const MAX_LOCAL = 4;
const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/;

/** Python's str.split() word count: runs of whitespace, ends ignored. */
export function words(text: string | null | undefined): number {
  const t = (text ?? "").trim();
  return t ? t.split(/\s+/u).length : 0;
}

const capWords = (limit: number) => (v: string | null | undefined, ctx: z.RefinementCtx) => {
  if (v && words(v) > limit) {
    ctx.addIssue({ code: "custom", message: `must be ${limit} words or fewer (got ${words(v)}); shorten it` });
  }
};

// ---- pydantic lax-mode scalars ----------------------------------------------------------------

const DIGITS = String.raw`\d(?:_?\d)*`;
const FLOAT_TEXT = new RegExp(String.raw`^[+-]?(?:(?:${DIGITS})(?:\.(?:${DIGITS})?)?|\.${DIGITS})(?:[eE][+-]?${DIGITS})?$`);
const INF_NAN = /^[+-]?(?:inf|infinity|nan)$/i;
const INT_TEXT = new RegExp(String.raw`^[+-]?${DIGITS}(?:\.0*)?$`);

function laxFloat(v: unknown): number | undefined {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") {
    const t = v.trim();
    if (FLOAT_TEXT.test(t)) return Number(t.replace(/_/g, ""));
    if (INF_NAN.test(t)) return /nan/i.test(t) ? NaN : t.startsWith("-") ? -Infinity : Infinity;
  }
  return undefined;
}

function laxInt(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isInteger(v) ? v : undefined;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") {
    const t = v.trim();
    if (INT_TEXT.test(t)) return Math.trunc(Number(t.replace(/_/g, ""))) || 0; // "-0" is 0
  }
  return undefined;
}

const TRUE_TEXT = new Set(["1", "on", "t", "true", "y", "yes"]);
const FALSE_TEXT = new Set(["0", "off", "f", "false", "n", "no"]);
function laxBool(v: unknown): boolean | undefined {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v === 1 ? true : v === 0 ? false : undefined;
  if (typeof v === "string") {
    const t = v.toLowerCase();
    if (TRUE_TEXT.has(t)) return true;
    if (FALSE_TEXT.has(t)) return false;
  }
  return undefined;
}

function validDate(y: number, m: number, d: number): boolean {
  if (y < 1) return false; // Python's dates start at year 1
  const dt = new Date(0);
  dt.setUTCFullYear(y, m - 1, d); // not Date.UTC, which reads years 0 to 99 as 1900 to 1999
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
const iso = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?$/i;

/** A date the way pydantic's lax mode reads one, as "YYYY-MM-DD", or undefined. */
function laxDate(v: unknown): string | undefined {
  let n: number | undefined;
  if (typeof v === "string") {
    let m = DATE_ONLY.exec(v);
    if (m) return validDate(+m[1]!, +m[2]!, +m[3]!) ? iso(+m[1]!, +m[2]!, +m[3]!) : undefined;
    m = DATE_TIME.exec(v);
    if (m) {
      const zero = +m[4]! === 0 && +m[5]! === 0 && +(m[6] ?? 0) === 0 && +(m[7] ?? 0) === 0;
      return zero && validDate(+m[1]!, +m[2]!, +m[3]!) ? iso(+m[1]!, +m[2]!, +m[3]!) : undefined;
    }
    const t = laxFloat(v);
    if (t === undefined || !/^\s*[+-]?[\d.]/.test(v)) return undefined;
    n = t;
  } else if (typeof v === "number") {
    n = v;
  }
  if (n === undefined || !Number.isFinite(n)) return undefined;
  const seconds = Math.abs(n) > 2e10 ? n / 1000 : n; // pydantic reads big numbers as milliseconds
  if (seconds % 86400 !== 0) return undefined;
  const dt = new Date(seconds * 1000);
  return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function lax<T>(read: (v: unknown) => T | undefined, kind: string) {
  return z.unknown().transform((v, ctx) => {
    const out = read(v);
    if (out === undefined) {
      ctx.addIssue({ code: "custom", message: `not a valid ${kind}`, params: { builtin: true } });
      return z.NEVER;
    }
    return out;
  });
}

const Float = lax(laxFloat, "number");
const Int = lax(laxInt, "integer");
const Bool = lax(laxBool, "boolean");
const DateField = lax(laxDate, "date");
const Str = z.string();

// ---- the models -------------------------------------------------------------------------------

export const NewsBite = z.object({
  headline: Str.superRefine(capWords(10)).describe("Max 10 words."),
  summary: Str.superRefine(capWords(35)).describe("One or two sentences, max 35 words."),
  source: Str.describe("Publication name, e.g. 'Reuters'."),
  topic: Str.default("").describe("Short label, ideally one of the reader's interests, e.g. 'AI'."),
});

const Time = Str.transform((v, ctx) => {
  if (!HHMM.test(v)) {
    ctx.addIssue({ code: "custom", message: "use 24-hour 'HH:MM', e.g. '09:30' or '14:00'" });
    return z.NEVER;
  }
  const [h, m] = v.split(":");
  return `${String(Number(h)).padStart(2, "0")}:${m}`; // '9:00' -> '09:00', so times sort as text
});

// Python accepts the attendee list as "with" or "with_" (populate_by_name)
const withAlias = (v: unknown) => {
  if (v && typeof v === "object" && !Array.isArray(v) && !("with" in v) && "with_" in v) {
    const { with_, ...rest } = v as Record<string, unknown>;
    return { ...rest, with: with_ };
  }
  return v;
};

export const Event = z.preprocess(withAlias, z.object({
  start: Time.describe("24-hour local time 'HH:MM'."),
  end: Time.describe("24-hour local time 'HH:MM'."),
  title: Str,
  important: Bool.default(false),
  with: z.array(Str).default([]).transform((v) => v.slice(0, 4)).describe("Key attendees, max 4."),
  note: Str.default("").superRefine(capWords(25))
    .describe("Only for important meetings: why it matters / what to prepare. Max 25 words."),
}));

export const Quote = z.object({
  symbol: Str,
  price: Float,
  change_pct: Float,
  shares: Float.nullable().default(null),
});

export const Occasion = z.object({
  name: Str,
  kind: z.enum(["birthday", "anniversary"]),
  when: Str.describe("'Today' or a short date like 'Dec 18'."),
  days_away: Int.default(0),
  detail: Str.default("").describe("e.g. 'turns 34' or '10th anniversary'."),
  gift_idea: Str.default("").superRefine(capWords(14)).describe("Max 14 words, based on what they like."),
});

export const Weather = z.object({
  summary: Str.default(""),
  high: Float.nullable().default(null),
  low: Float.nullable().default(null),
  unit: Str.default("F"),
  rain_pct: Int.nullable().default(null),
  uv: Float.nullable().default(null),
  gear: z.array(z.enum(["umbrella", "jacket", "coat", "sunglasses"])).default([]),
});

export const DailyQuote = z.object({
  text: Str,
  author: Str,
  work: Str.default(""),
  because: Str.default("").describe("Why this quote, e.g. 'For yesterday's 6 hours of meetings.'"),
});

export const Poem = z.object({
  kind: z.enum(["haiku", "poem"]).default("haiku"),
  title: Str.default(""),
  lines: z.array(Str).transform((raw, ctx) => {
    const v = raw.map((l) => l.trim()).filter(Boolean);
    if (v.length < 3 || v.length > 6) {
      ctx.addIssue({ code: "custom", message: "3 to 6 lines" });
      return z.NEVER;
    }
    for (const l of v) {
      if (words(l) > 10) {
        ctx.addIssue({ code: "custom", message: `line too long (${words(l)} words, max 10): ${pyRepr(l)}` });
        return z.NEVER;
      }
    }
    return v;
  }),
});

/** Python's repr() of a str, for error messages that quote a line back. */
export function pyRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  const body = s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")
    .replace(new RegExp(q, "g"), `\\${q}`);
  return `${q}${body}${q}`;
}

/** Like pydantic, the length check only runs once every item is valid. */
const listMax = (item: z.ZodType, max: number, what: string) => (v: unknown[], ctx: z.RefinementCtx) => {
  if (v.length > max && v.every((x) => item.safeParse(x).success)) ctx.addIssue({ code: "custom", message: `at most ${max} ${what} (got ${v.length}); keep the best` });
};

/** Stable sort by a text or number key, like Python's sorted(). */
function sortedBy<T>(v: T[], key: (x: T) => string | number): T[] {
  return v.map((x, i) => [x, i] as const)
    .sort(([a, i], [b, j]) => { const ka = key(a), kb = key(b); return ka < kb ? -1 : ka > kb ? 1 : i - j; })
    .map(([x]) => x);
}

export const Edition = z.object({
  date: DateField,
  reader: Str.nullable().default(null),
  city: Str.nullable().default(null),
  weather: z.preprocess((v) => (typeof v === "string" ? { summary: v } : v), Weather.nullable())
    .default(null).describe("From get_weather, unchanged."),
  quote: DailyQuote.nullable().default(null).describe("From get_daily_quote. Shown under the top headline."),
  poem: Poem.nullable().default(null).describe("An ORIGINAL haiku (5-7-5) or short poem about the reader's day."),
  lead_note: Str.nullable().default(null).superRefine(capWords(25))
    .describe("One line on the day's biggest story. Max 25 words."),
  news_world: z.array(NewsBite).default([]).superRefine(listMax(NewsBite, MAX_WORLD, "international bites"))
    .describe(`International, up to ${MAX_WORLD}, interests first.`),
  news_local: z.array(NewsBite).default([]).superRefine(listMax(NewsBite, MAX_LOCAL, "local bites"))
    .describe(`Local to the reader's city, up to ${MAX_LOCAL}.`),
  schedule: z.array(Event).default([]).transform((v, ctx) => {
    if (v.filter((e) => e.important).length > 3) {
      ctx.addIssue({ code: "custom", message: "mark at most 3 events as important" });
      return z.NEVER;
    }
    return sortedBy(v, (e) => e.start).slice(0, 14);
  }).describe("ALL of today's timed events, for the day view."),
  all_day: z.array(Str).default([]).describe("All-day events, e.g. 'Holiday party'."),
  markets: z.array(Quote).default([]).describe("From get_quotes. Never invent prices."),
  market_flags: z.array(Str).default([]).transform((v) => v.slice(0, 4))
    .describe("From get_quotes (the reader's own rules). Never add advice."),
  occasions: z.array(Occasion).default([]).transform((v) => sortedBy(v, (o) => o.days_away).slice(0, 6))
    .describe("Birthdays/anniversaries today and in the next 15 days."),
  puzzle_words: z.array(Str).default([]).describe("Only used if the reader likes word searches."),
});

export type Edition = z.output<typeof Edition>;

/**
 * Edition.model_dump(mode="json", by_alias=True) as Python's json writes it: the schema's float
 * fields (a market's price, change and shares, the weather's high, low and UV index) are wrapped
 * in PyFloat, so pyDumps writes 46.0 where Python does. The archive's edition.json uses this.
 */
export function editionJson(e: Edition): Record<string, unknown> {
  const f = (v: number | null | undefined) => (typeof v === "number" ? new PyFloat(v) : v);
  return {
    ...e,
    weather: e.weather && { ...e.weather, high: f(e.weather.high), low: f(e.weather.low), uv: f(e.weather.uv) },
    markets: e.markets.map((m) => ({ ...m, price: f(m.price), change_pct: f(m.change_pct), shares: f(m.shares) })),
  };
}

export interface FieldError {
  /** Dotted path, e.g. "schedule.0.start", the same as Python's error "loc". */
  field: string;
  problem: string;
  /** True for the schema's own rules (word limits, list sizes); false for type errors. */
  custom: boolean;
}

export type Checked = { ok: true; edition: Edition } | { ok: false; errors: FieldError[] };

export function checkEdition(raw: unknown): Checked {
  const r = Edition.safeParse(raw);
  if (r.success) return { ok: true, edition: r.data };
  return {
    ok: false,
    errors: r.error.issues.map((i) => ({
      field: i.path.map(String).join("."),
      problem: i.message,
      custom: i.code === "custom" && !(i as { params?: { builtin?: boolean } }).params?.builtin,
    })),
  };
}
