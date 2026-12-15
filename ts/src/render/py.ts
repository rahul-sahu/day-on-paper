// Python habits the template depends on, copied exactly: % and str.format of floats (correctly
// rounded from the exact binary value, ties to even, "-0" kept, "inf"/"nan" spelled out), round(),
// str() of a float, sum() of floats (compensated since Python 3.12), floor division and dates.
//
// Each one matched Python; test/render.golden.test.ts and test/py.test.ts keep the results.

/** The Python exceptions the ported code raises, by name. */
export type PyErrorType = "TypeError" | "ZeroDivisionError" | "StopIteration" | "ValueError" | "KeyError" | "IndexError"
  | "AttributeError" | "OverflowError" | "FileNotFoundError" | "PermissionError" | "RuntimeError";

/** Raised where the Python code raises, so a bad edition fails the same way in both. */
export class PyError extends Error {
  constructor(readonly pyType: PyErrorType, message: string) {
    super(`${pyType}: ${message}`);
    this.name = "PyError";
  }
}

/** A number that Python holds as a float, so it is written as 47.0, not 47 (in TOML and JSON). */
export class PyFloat {
  constructor(readonly value: number) {}
}

const F64 = new DataView(new ArrayBuffer(8));

/** |x| as m * 2**e with m a non-negative integer (x finite). */
function exact(x: number): { m: bigint; e: number } {
  F64.setFloat64(0, Math.abs(x));
  const hi = F64.getUint32(0);
  const lo = F64.getUint32(4);
  const biased = hi >>> 20;
  const frac = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  if (biased === 0) return { m: frac, e: -1074 };      // subnormal (or zero)
  return { m: frac | (1n << 52n), e: biased - 1075 };
}

/** True for negative numbers and -0, as Python's formatting sees the sign. */
const negative = (x: number) => x < 0 || Object.is(x, -0);

/**
 * Python's `'%.{prec}f' % x`, `'%+.{prec}f' % x` and `'{:,.{prec}f}'.format(x)`: the exact value of
 * the double, rounded half to even at `prec` decimals. JavaScript's toFixed rounds ties away from
 * zero, drops the sign of -0 and switches to exponents past 1e21, so it can't be used.
 */
export function pyFixed(x: number, prec: number, opts: { plus?: boolean; commas?: boolean } = {}): string {
  const sign = (neg: boolean) => (neg ? "-" : opts.plus ? "+" : "");
  if (Number.isNaN(x)) return `${opts.plus ? "+" : ""}nan`; // Python never prints a sign of NaN but "+"
  if (!Number.isFinite(x)) return `${sign(x < 0)}inf`;
  const { m, e } = exact(x);
  const scale = 10n ** BigInt(prec);
  let n: bigint;
  if (e >= 0) {
    n = (m << BigInt(e)) * scale;
  } else {
    const num = m * scale;
    const den = 1n << BigInt(-e);
    n = num / den;
    const twice = (num % den) * 2n;
    if (twice > den || (twice === den && n % 2n === 1n)) n += 1n;
  }
  let digits = n.toString().padStart(prec + 1, "0");
  let int = digits.slice(0, digits.length - prec);
  const frac = digits.slice(digits.length - prec);
  if (opts.commas) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  digits = prec > 0 ? `${int}.${frac}` : int;
  return sign(negative(x)) + digits;
}

/** Python's round(x, ndigits) for a float: the nearest double to the correctly rounded decimal. */
export function pyRound(x: number, ndigits: number): number {
  if (!Number.isFinite(x)) return x;
  return Number(pyFixed(x, ndigits));
}

/** Python's str()/repr() of a float: shortest round-trip digits, "1.0", "-0.0", "1e+16", "1e-05". */
export function pyFloat(x: number): string {
  if (Number.isNaN(x)) return "nan";
  if (!Number.isFinite(x)) return x < 0 ? "-inf" : "inf";
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
  const [mant, expText] = x.toExponential().split("e") as [string, string]; // shortest digits, like repr
  const exp = Number(expText);
  const neg = mant.startsWith("-");
  const digits = mant.replace("-", "").replace(".", "");
  let body: string;
  if (exp < -4 || exp >= 16) {
    const lead = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    body = `${lead}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
  } else if (exp < 0) {
    body = `0.${"0".repeat(-exp - 1)}${digits}`;
  } else if (digits.length <= exp + 1) {
    body = `${digits}${"0".repeat(exp + 1 - digits.length)}.0`;
  } else {
    body = `${digits.slice(0, exp + 1)}.${digits.slice(exp + 1)}`;
  }
  return (neg ? "-" : "") + body;
}

/**
 * Python's sum() of floats from Python 3.12 on: Neumaier's compensated summation, starting from
 * the int 0, with the compensation added at the end only when it is finite and not zero.
 */
export function pySum(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  let f = 0 + xs[0]!; // int 0 + float: the float itself, but -0.0 becomes 0.0
  let c = 0;
  for (const x of xs.slice(1)) {
    const t = f + x;
    if (Math.abs(f) >= Math.abs(x)) c += (f - t) + x;
    else c += (x - t) + f;
    f = t;
  }
  if (c && Number.isFinite(c)) f += c;
  return f;
}

/** Python's a // b and divmod for ints. */
export const floorDiv = (a: number, b: number) => Math.floor(a / b);
export const divmod = (a: number, b: number): [number, number] => {
  const q = Math.floor(a / b);
  return [q, a - q * b];
};

/** Python's str() of a value the template prints: str, int, float, bool, None. */
export function pyStr(v: unknown): string {
  if (v === undefined) return ""; // Jinja's Undefined prints nothing
  if (v === null) return "None";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") return Number.isInteger(v) && !Object.is(v, -0) ? String(v) : pyFloat(v);
  return String(v);
}

// ---- dates ("YYYY-MM-DD", as the schema returns them) --------------------------------------------

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
  "October", "November", "December"];

function parts(d: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) throw new Error(`not a date: ${d}`);
  return [+m[1]!, +m[2]!, +m[3]!];
}

/** date.toordinal(): 0001-01-01 is day 1. */
export function toordinal(d: string): number {
  const [y, mo, da] = parts(d);
  const t = new Date(0);
  t.setUTCFullYear(y, mo - 1, da); // setUTCFullYear keeps years below 100 as written
  return Math.round(t.getTime() / 86_400_000) + 719_163;
}

/** date.weekday(): Monday is 0. */
export const weekday = (d: string) => (toordinal(d) + 6) % 7;

/**
 * date.strftime for the codes the ported code uses, in the C locale Python runs in:
 * %A weekday, %B month, %b its first three letters, %-d day without padding, %Y year. Years below 1000 print unpadded, as
 * Python on glibc did here; Python builds that normalize %Y print "0005" instead.
 */
export function strftime(d: string, fmt: string): string {
  const [y, mo, da] = parts(d);
  return fmt.replace(/%(-d|[ABbY%])/g, (_, c: string) =>
    c === "A" ? DAYS[weekday(d)]! : c === "B" ? MONTHS[mo - 1]! : c === "b" ? MONTHS[mo - 1]!.slice(0, 3) : c === "-d" ? String(da) : c === "Y" ? String(y) : "%");
}
