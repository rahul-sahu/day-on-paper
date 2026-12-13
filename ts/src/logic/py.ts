// More Python habits, for the code in src/logic/: int() and float() of text, str.strip(), %g,
// truthiness, the sign of %, sorting text by code point, subscripting parsed JSON, and the
// calendar arithmetic of datetime (dates as "YYYY-MM-DD", years 1 to 9999, as Python has them).
//
// Each is checked against Python itself by test/logic.parity.test.ts, through the functions that use it.
import { PyError, toordinal } from "../render/py.js";
import { pyRepr } from "../schema.js";

// ---- text --------------------------------------------------------------------------------------

/** The characters str.isspace() counts, which str.strip(), split(), int() and float() skip. */
const SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const LEAD = new RegExp(`^[${SPACE}]+`, "u");
const TRAIL = new RegExp(`[${SPACE}]+$`, "u");
const RUNS = new RegExp(`[${SPACE}]+`, "u");

/** str.strip() with no argument (JavaScript's trim() also strips U+FEFF and keeps U+001C to U+001F). */
export const pyStrip = (s: string) => s.replace(LEAD, "").replace(TRAIL, "");

/** str.strip(chars): drops any of these characters from both ends. */
export function pyStripChars(s: string, chars: string): string {
  const set = new Set(Array.from(chars));
  const cps = Array.from(s);
  let a = 0, b = cps.length;
  while (a < b && set.has(cps[a]!)) a++;
  while (b > a && set.has(cps[b - 1]!)) b--;
  return cps.slice(a, b).join("");
}

/** str.rstrip(chars). */
export function pyRstripChars(s: string, chars: string): string {
  const set = new Set(Array.from(chars));
  const cps = Array.from(s);
  let b = cps.length;
  while (b > 0 && set.has(cps[b - 1]!)) b--;
  return cps.slice(0, b).join("");
}

/** str.split() with no argument: runs of whitespace, none at the ends. */
export const pySplit = (s: string): string[] => { const t = pyStrip(s); return t ? t.split(RUNS) : []; };

/** len() of a str: code points, not UTF-16 units. */
export const pyLen = (s: string) => Array.from(s).length;

/** Python orders text by code point; JavaScript's default sort goes by UTF-16 unit. */
export function pyCompare(a: string, b: string): number {
  const x = Array.from(a), y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d) return d;
  }
  return x.length - y.length;
}

/** str.isalpha() of one character: letters of any script (categories Lu, Ll, Lt, Lm, Lo). */
export const pyIsAlpha = (ch: string) => /^\p{L}$/u.test(ch);

/** A Unicode decimal digit's value: digits come in runs of ten, 0 first, so count back to the 0. */
function digitValue(ch: string): number {
  let cp = ch.codePointAt(0)!;
  let n = 0;
  while (/^\p{Nd}$/u.test(String.fromCodePoint(cp - 1))) { cp--; n++; }
  return n % 10;
}

/** What int() and float() do first: any Unicode digit becomes its ASCII digit, any space a space. */
const ONE_SPACE = new RegExp(`^[${SPACE}]$`, "u");
function asciiDigits(s: string): string {
  return Array.from(s).map((ch) => (/^\p{Nd}$/u.test(ch) ? String(digitValue(ch)) : ONE_SPACE.test(ch) ? " " : ch)).join("");
}

/** int(text): optional sign, decimal digits of any script, single underscores between digits. */
export function pyInt(s: string): number {
  const t = pyStrip(asciiDigits(s));
  if (!/^[+-]?[0-9](?:_?[0-9])*$/.test(t)) throw new PyError("ValueError", `invalid literal for int() with base 10: ${JSON.stringify(s)}`);
  return Number(t.replace(/_/g, ""));
}

const DIGITS = "[0-9](?:_?[0-9])*";
const FLOAT_TEXT = new RegExp(`^[+-]?(?:${DIGITS}(?:\\.(?:${DIGITS})?)?|\\.${DIGITS})(?:[eE][+-]?${DIGITS})?$`);

/** float(x) of a value parsed from JSON: numbers, True and False, and text as Python reads it. */
export function pyFloatOf(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") {
    const t = pyStrip(asciiDigits(v));
    const word = /^([+-]?)(inf|infinity|nan)$/i.exec(t);
    if (word) return word[2]!.toLowerCase() === "nan" ? NaN : word[1] === "-" ? -Infinity : Infinity;
    if (FLOAT_TEXT.test(t)) return Number(t.replace(/_/g, ""));
    throw new PyError("ValueError", `could not convert string to float: ${JSON.stringify(v)}`);
  }
  throw new PyError("TypeError", `float() argument must be a string or a real number, not '${pyTypeName(v)}'`);
}

// ---- values ------------------------------------------------------------------------------------

/** The Python type of a value parsed from JSON. */
export function pyTypeName(v: unknown): string {
  if (v === null || v === undefined) return "NoneType";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "number") return Number.isInteger(v) ? "int" : "float";
  if (typeof v === "string") return "str";
  if (Array.isArray(v)) return "list";
  return "dict";
}

/** Python's truth of a value parsed from JSON: None, False, 0, "", [] and {} are false; NaN is true. */
export function pyTruthy(v: unknown): boolean {
  if (v === null || v === undefined || v === false || v === "" || v === 0) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
}

/** `a or b`: a when it is true, else b. */
export const pyOr = <A, B>(a: A, b: B): A | B => (pyTruthy(a) ? a : b);

/** Python's % for numbers: the result takes the divisor's sign. */
export const pyMod = (a: number, b: number) => { const r = a % b; return r !== 0 && (r < 0) !== (b < 0) ? r + b : r; };

/** dict.get(key, default) on a value that must be a dict. */
export function pyGet(obj: unknown, key: string, dflt: unknown = null): unknown {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    throw new PyError("AttributeError", `'${pyTypeName(obj)}' object has no attribute 'get'`);
  }
  return Object.prototype.hasOwnProperty.call(obj, key) ? (obj as Record<string, unknown>)[key] : dflt;
}

/** obj[key] on parsed JSON, failing as Python does: KeyError, IndexError or TypeError. */
export function pyItem(obj: unknown, key: string | number): unknown {
  if (Array.isArray(obj)) {
    if (typeof key !== "number") throw new PyError("TypeError", "list indices must be integers or slices, not str");
    const i = key < 0 ? obj.length + key : key;
    if (i < 0 || i >= obj.length) throw new PyError("IndexError", "list index out of range");
    return obj[i];
  }
  if (typeof obj === "string") {
    if (typeof key !== "number") throw new PyError("TypeError", "string indices must be integers, not 'str'");
    const cps = Array.from(obj);
    const i = key < 0 ? cps.length + key : key;
    if (i < 0 || i >= cps.length) throw new PyError("IndexError", "string index out of range");
    return cps[i];
  }
  if (obj !== null && typeof obj === "object") {
    // JSON keys are text, so obj[0] finds nothing
    if (typeof key === "string" && Object.prototype.hasOwnProperty.call(obj, key)) return (obj as Record<string, unknown>)[key];
    throw new PyError("KeyError", JSON.stringify(key));
  }
  throw new PyError("TypeError", `'${pyTypeName(obj)}' object is not subscriptable`);
}

/** format(x, "g"): six significant digits, trailing zeros dropped, exponent from 1e-5 and 1e+06 on. */
export function pyG(x: number, prec = 6): string {
  if (Number.isNaN(x)) return "nan";
  if (!Number.isFinite(x)) return x < 0 ? "-inf" : "inf";
  const p = prec === 0 ? 1 : prec;
  const sign = x < 0 || Object.is(x, -0) ? "-" : "";
  if (x === 0) return `${sign}0`;
  let { digits, exp } = significant(Math.abs(x), p);
  let body: string;
  if (exp >= -4 && exp < p) {
    // fixed: p - 1 - exp decimals
    const dec = p - 1 - exp;
    const s = digits.toString();
    if (dec >= 0) {
      const padded = s.padStart(dec + 1, "0");
      body = `${padded.slice(0, padded.length - dec)}.${padded.slice(padded.length - dec)}`;
    } else body = s + "0".repeat(-dec);
    if (body.includes(".")) body = body.replace(/0+$/, "").replace(/\.$/, "");
  } else {
    const s = digits.toString();
    let mant = s.length > 1 ? `${s[0]}.${s.slice(1)}` : s;
    mant = mant.includes(".") ? mant.replace(/0+$/, "").replace(/\.$/, "") : mant;
    body = `${mant}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
  }
  return sign + body;
}

/** |x| rounded half to even, from its exact binary value, to p significant digits: digits * 10**(exp - p + 1). */
function significant(x: number, p: number): { digits: bigint; exp: number } {
  const F = new DataView(new ArrayBuffer(8));
  F.setFloat64(0, x);
  const hi = F.getUint32(0), lo = F.getUint32(4);
  const biased = hi >>> 20;
  const frac = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  const m = biased === 0 ? frac : frac | (1n << 52n);
  const e2 = biased === 0 ? -1074 : biased - 1075;
  // x = num / den exactly
  const num = e2 >= 0 ? m << BigInt(e2) : m;
  const den = e2 >= 0 ? 1n : 1n << BigInt(-e2);
  let exp = Math.floor(Math.log10(x));
  for (;;) {
    const shift = p - 1 - exp; // scale by 10**shift
    const n = shift >= 0 ? num * 10n ** BigInt(shift) : num;
    const d = shift >= 0 ? den : den * 10n ** BigInt(-shift);
    let q = n / d;
    const twice = (n % d) * 2n;
    if (twice > d || (twice === d && q % 2n === 1n)) q += 1n;
    const lowest = 10n ** BigInt(p - 1), top = 10n ** BigInt(p);
    if (q >= top) {
      // log10 guessed low, or rounding carried into a new digit
      if (n / d >= top) { exp++; continue; }
      return { digits: q / 10n, exp: exp + 1 };
    }
    if (q < lowest) { exp--; continue; }
    return { digits: q, exp };
  }
}

// ---- dates -------------------------------------------------------------------------------------

const DIM = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const isLeap = (y: number) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
export const daysInMonth = (y: number, m: number) => (m === 2 && isLeap(y) ? 29 : DIM[m]!);
const pad = (n: number, w: number) => String(n).padStart(w, "0");
export const isoDate = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;

/** date(y, m, d): ValueError for a day that doesn't exist. */
export function pyDate(y: number, m: number, d: number): string {
  if (!(y >= 1 && y <= 9999)) throw new PyError("ValueError", `year ${y} is out of range`);
  if (!(m >= 1 && m <= 12)) throw new PyError("ValueError", "month must be in 1..12");
  if (!(d >= 1 && d <= daysInMonth(y, m))) throw new PyError("ValueError", "day is out of range for month");
  return isoDate(y, m, d);
}

/** The parts of a "YYYY-MM-DD" date. */
export function ymd(d: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) throw new Error(`not a date: ${d}`);
  return [+m[1]!, +m[2]!, +m[3]!];
}

/** date.fromordinal(n): Python's own _ord2ymd. */
export function fromordinal(n: number): string {
  if (!(n >= 1 && n <= 3652059)) throw new PyError("OverflowError", "date value out of range");
  let k = n - 1;
  const n400 = Math.floor(k / 146097); k %= 146097;
  let year = n400 * 400 + 1;
  const n100 = Math.floor(k / 36524); k %= 36524;
  const n4 = Math.floor(k / 1461); k %= 1461;
  const n1 = Math.floor(k / 365); k %= 365;
  year += n100 * 100 + n4 * 4 + n1;
  if (n1 === 4 || n100 === 4) return isoDate(year - 1, 12, 31);
  let month = 1;
  while (k >= daysInMonth(year, month)) { k -= daysInMonth(year, month); month++; }
  return isoDate(year, month, k + 1);
}

/** date + timedelta(days=n): OverflowError past year 1 or 9999. */
export const addDays = (d: string, n: number) => fromordinal(toordinal(d) + n);

/** (a - b).days for two dates. */
export const daysBetween = (a: string, b: string) => toordinal(a) - toordinal(b);

/** datetime.strptime(s, "%Y-%m-%d").date(), with _strptime's own patterns (\d is any Unicode digit). */
export function strptimeYmd(s: string): string {
  const m = /^(\p{Nd}{4})-(1[0-2]|0[1-9]|[1-9])-(3[01]|[12]\p{Nd}|0[1-9]|[1-9]| [1-9])/u.exec(s);
  if (!m) throw new PyError("ValueError", `time data ${JSON.stringify(s)} does not match format '%Y-%m-%d'`);
  if (m[0].length !== s.length) throw new PyError("ValueError", `unconverted data remains: ${s.slice(m[0].length)}`);
  return pyDate(pyInt(m[1]!), pyInt(m[2]!), pyInt(m[3]!));
}

/** A datetime as microseconds of wall time since 0001-01-01, and its UTC offset if it has one. */
export interface PyDateTime { us: bigint; offset: bigint | null }

const US_DAY = 86_400_000_000n;
const isAsciiDigits = (s: string) => /^[0-9]+$/.test(s);
const bad = (s: string) => new PyError("ValueError", `Invalid isoformat string: ${pyRepr(s)}`);

function component(s: string, n: number): number {
  if (s.length !== n || !isAsciiDigits(s)) throw new PyError("ValueError", "Invalid isoformat string");
  return Number(s);
}

/** datetime's _find_isoformat_datetime_separator, over the text's code points. */
function separatorAt(s: string[]): number {
  const n = s.length;
  const digit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9" && c.length === 1;
  if (n === 7) return 7;
  if (s[4] === "-") {
    if (s[5] === "W") {
      if (n > 8 && s[8] === "-") {
        if (n === 9) throw new PyError("ValueError", "Invalid ISO string");
        if (n > 10 && digit(s[10])) return 8;
        return 10;
      }
      return 8;
    }
    return 10;
  }
  if (s[4] === "W") {
    let i = 7;
    while (i < n && digit(s[i])) i++;
    if (i < 9) return i;
    return i % 2 === 0 ? 7 : 8;
  }
  return 8;
}

/** ISO week date to (year, month, day), as _isoweek_to_gregorian. */
function isoWeek(year: number, week: number, day: number): [number, number, number] {
  if (!(year >= 1 && year <= 9999)) throw new PyError("ValueError", `Year is out of range: ${year}`);
  const jan1 = toordinal(isoDate(year, 1, 1));
  if (!(week > 0 && week < 53)) {
    const first = jan1 % 7;
    if (!(week === 53 && (first === 4 || (first === 3 && isLeap(year))))) throw new PyError("ValueError", `Invalid week: ${week}`);
  }
  if (!(day > 0 && day < 8)) throw new PyError("ValueError", `Invalid weekday: ${day} (range is [1, 7])`);
  // Monday of week 1
  const wd = (jan1 + 6) % 7;
  let monday = jan1 - wd;
  if (wd > 3) monday += 7;
  return ymd(fromordinal(monday + (week - 1) * 7 + (day - 1)));
}

function isoDatePart(s: string): [number, number, number] {
  if (![7, 8, 10].includes(s.length) || !/^[\x00-\x7f]*$/.test(s)) throw new PyError("ValueError", "Invalid isoformat string");
  const year = component(s.slice(0, 4), 4);
  const sep = s[4] === "-";
  let pos = 4 + (sep ? 1 : 0);
  if (s.slice(pos, pos + 1) === "W") {
    pos += 1;
    const week = component(s.slice(pos, pos + 2), 2);
    pos += 2;
    let day = 1;
    if (s.length > pos) {
      if ((s.slice(pos, pos + 1) === "-") !== sep) throw new PyError("ValueError", "Inconsistent use of dash separator");
      pos += sep ? 1 : 0;
      day = component(s.slice(pos, pos + 1), 1);
    }
    return isoWeek(year, week, day);
  }
  const month = component(s.slice(pos, pos + 2), 2);
  pos += 2;
  if ((s.slice(pos, pos + 1) === "-") !== sep) throw new PyError("ValueError", "Inconsistent use of dash separator");
  pos += sep ? 1 : 0;
  return [year, month, component(s.slice(pos, pos + 2), 2)];
}

/** HH[:?MM[:?SS]][{.,}ffffff], as CPython's parse_hh_mm_ss_ff. */
function hhmmss(t: string): [number, number, number, number] {
  const comps: [number, number, number, number] = [0, 0, 0, 0];
  let pos = 0;
  let sep = false;
  for (let c = 0; c < 3; c++) {
    comps[c] = component(t.slice(pos, pos + 2), 2);
    pos += 2;
    const next = t.slice(pos, pos + 1);
    if (c === 0) sep = next === ":";
    // CPython's C parser (which datetime uses, unlike the pure-Python one) lets a decimal mark
    // follow the hour or the minute too: "14.5" is 14:00:00.5
    if (!next || c >= 2 || next === "." || next === ",") break;
    if (sep && next !== ":") throw new PyError("ValueError", `Invalid time separator: ${next}`);
    pos += sep ? 1 : 0;
  }
  if (pos < t.length) {
    if (!".,".includes(t[pos]!)) throw new PyError("ValueError", "Invalid microsecond component");
    pos += 1;
    const rest = t.slice(pos);
    if (!/^\p{Nd}+$/u.test(rest)) throw new PyError("ValueError", "Non-digit values in fraction");
    const take = Math.min(rest.length, 6);
    comps[3] = Number(rest.slice(0, take)) * 10 ** (6 - take);
  }
  return comps;
}

function isoTimePart(t: string): { time: [number, number, number, number]; offset: bigint | null } {
  if (t.length < 2) throw new PyError("ValueError", "Isoformat time too short");
  if (!/^[\x00-\x7f]*$/.test(t)) throw new PyError("ValueError", "Invalid isoformat string");
  const tzPos = (t.indexOf("-") + 1) || (t.indexOf("+") + 1) || (t.indexOf("Z") + 1);
  const time = hhmmss(tzPos > 0 ? t.slice(0, tzPos - 1) : t);
  let offset: bigint | null = null;
  if (tzPos === t.length && t.endsWith("Z")) offset = 0n;
  else if (tzPos > 0) {
    const tz = t.slice(tzPos);
    if ([0, 1, 3].includes(tz.length)) throw new PyError("ValueError", "Malformed time zone string");
    const [h, m, s, us] = hhmmss(tz);
    const size = ((BigInt(h) * 60n + BigInt(m)) * 60n + BigInt(s)) * 1_000_000n + BigInt(us);
    offset = t[tzPos - 1] === "-" ? -size : size;
    if (offset <= -US_DAY || offset >= US_DAY) throw new PyError("ValueError", "offset must be a timedelta strictly between -timedelta(hours=24) and timedelta(hours=24)");
  }
  return { time, offset };
}

/** datetime.fromisoformat(s), as Python 3.11 and later read it. */
export function fromisoformat(s: string): PyDateTime {
  const cps = Array.from(s); // Python indexes code points
  if (cps.length < 7) throw bad(s);
  let y: number, mo: number, d: number, sep: number;
  try {
    sep = separatorAt(cps);
    [y, mo, d] = isoDatePart(cps.slice(0, sep).join(""));
  } catch (e) {
    if (e instanceof PyError && e.pyType === "ValueError") throw bad(s);
    throw e;
  }
  const t = cps.slice(sep + 1).join("");
  let time: [number, number, number, number] = [0, 0, 0, 0];
  let offset: bigint | null = null;
  // the C parser wants a time after a separator, even an empty one ("2026-12-12T" is refused)
  if (cps.length > sep) {
    try {
      ({ time, offset } = isoTimePart(t));
    } catch (e) {
      if (e instanceof PyError && e.pyType === "ValueError") throw bad(s);
      throw e;
    }
  }
  const day = pyDate(y, mo, d);
  const [h, mi, se, us] = time;
  if (h > 23) throw new PyError("ValueError", "hour must be in 0..23");
  if (mi > 59) throw new PyError("ValueError", "minute must be in 0..59");
  if (se > 59) throw new PyError("ValueError", "second must be in 0..59");
  const wall = BigInt(toordinal(day)) * US_DAY + ((BigInt(h) * 60n + BigInt(mi)) * 60n + BigInt(se)) * 1_000_000n + BigInt(us);
  return { us: wall, offset };
}

/** (a - b).total_seconds() of two datetimes; TypeError when only one knows its time zone. */
export function secondsBetween(a: PyDateTime, b: PyDateTime): number {
  if ((a.offset === null) !== (b.offset === null)) throw new PyError("TypeError", "can't subtract offset-naive and offset-aware datetimes");
  const diff = (a.us - (a.offset ?? 0n)) - (b.us - (b.offset ?? 0n));
  return Number(diff) / 1e6; // exact up to 2**53 microseconds (285 years)
}
