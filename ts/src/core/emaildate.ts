// email.utils.parsedate_to_datetime(...).isoformat(), for the dates in RSS feeds: Python's own
// lenient reading of RFC 2822 dates (email._parseaddr._parsedate_tz), step by step.
import { pyInt, pySplit } from "../logic/py.js";
import { pyDate } from "../logic/py.js";
import { PyError } from "../render/py.js";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const ZONES: Record<string, number> = { UT: 0, UTC: 0, GMT: 0, Z: 0, AST: -400, ADT: -300, EST: -500, EDT: -400,
  CST: -600, CDT: -500, MST: -700, MDT: -600, PST: -800, PDT: -700 };

const isDigit = (ch: string | undefined) => ch !== undefined && /^\p{Nd}$/u.test(ch);
const last = (s: string) => Array.from(s).pop();
const dropLast = (s: string) => Array.from(s).slice(0, -1).join("");

/** _parsedate_tz: [year, month, day, hour, minute, second, offset in seconds or null], or null. */
export function parsedateTz(input: string): [number, number, number, number, number, number, number | null] | null {
  if (!input) return null;
  let data = pySplit(input);
  if (!data.length) return null;
  if (data[0]!.endsWith(",") || DAYS.includes(data[0]!.toLowerCase())) {
    data.shift();
  } else {
    const i = data[0]!.lastIndexOf(",");
    if (i >= 0) data[0] = data[0]!.slice(i + 1);
  }
  if (data.length === 3) { // RFC 850 date, deprecated
    const stuff = data[0]!.split("-");
    if (stuff.length === 3) data = [...stuff, ...data.slice(1)];
  }
  if (data.length === 4) {
    const s = data[3]!;
    let i = s.indexOf("+");
    if (i === -1) i = s.indexOf("-");
    if (i > 0) data.splice(3, data.length - 3, s.slice(0, i), s.slice(i));
    else data.push(""); // dummy tz
  }
  if (data.length < 5) return null;
  let [dd, mm, yy, tm, tz] = data.slice(0, 5) as [string, string, string, string, string];
  if (!(dd && mm && yy)) return null;
  mm = mm.toLowerCase();
  if (!MONTHS.includes(mm)) {
    [dd, mm] = [mm, dd.toLowerCase()];
    if (!MONTHS.includes(mm)) return null;
  }
  let month = MONTHS.indexOf(mm) + 1;
  if (month > 12) month -= 12;
  if (last(dd) === ",") dd = dropLast(dd);
  if (yy.indexOf(":") > 0) [yy, tm] = [tm, yy];
  if (last(yy) === ",") {
    yy = dropLast(yy);
    if (!yy) return null;
  }
  if (!isDigit(Array.from(yy)[0])) [yy, tz] = [tz, yy];
  if (last(tm) === ",") tm = dropLast(tm);
  if (tm === "") throw new PyError("IndexError", "string index out of range");
  let parts = tm.split(":");
  let thh: string, tmm: string, tss: string;
  if (parts.length === 2) [thh, tmm, tss] = [parts[0]!, parts[1]!, "0"];
  else if (parts.length === 3) [thh, tmm, tss] = parts as [string, string, string];
  else if (parts.length === 1 && parts[0]!.includes(".")) {
    parts = parts[0]!.split(".");
    if (parts.length === 2) [thh, tmm, tss] = [parts[0]!, parts[1]!, "0"];
    else if (parts.length === 3) [thh, tmm, tss] = parts as [string, string, string];
    else return null;
  } else return null;
  let year: number, day: number, h: number, m: number, sec: number;
  try {
    [year, day, h, m, sec] = [pyInt(yy), pyInt(dd), pyInt(thh), pyInt(tmm), pyInt(tss)];
  } catch (e) {
    if (e instanceof PyError && e.pyType === "ValueError") return null;
    throw e;
  }
  if (year < 100) year += year > 68 ? 1900 : 2000;
  let offset: number | null = null;
  const zone = tz.toUpperCase();
  if (zone in ZONES) offset = ZONES[zone]!;
  else {
    try { offset = pyInt(zone); } catch { /* not a number: no zone */ }
    if (offset === 0 && zone.startsWith("-")) offset = null;
  }
  if (offset) {
    const sign = offset < 0 ? -1 : 1;
    const o = Math.abs(offset);
    offset = sign * (Math.floor(o / 100) * 3600 + (o % 100) * 60);
  }
  return [year, month, day, h, m, sec, offset];
}

const two = (n: number) => String(n).padStart(2, "0");

/** repr(timedelta(seconds=s)): days and seconds, the seconds always 0 to 86399. */
function timedeltaRepr(s: number): string {
  const days = Math.floor(s / 86400), secs = s - days * 86400;
  const parts = [days ? `days=${days}` : "", secs ? `seconds=${secs}` : ""].filter(Boolean);
  return `datetime.timedelta(${parts.join(", ") || "0"})`;
}

/** parsedate_to_datetime(s).isoformat(); throws (as Python raises) for anything it can't read. */
export function rfc2822ToIso(s: string): string {
  const t = parsedateTz(s);
  if (t === null) throw new PyError("ValueError", `Invalid date value or format "${s}"`);
  const [y, mo, d, h, mi, sec, tz] = t;
  const date = pyDate(y, mo, d); // ValueError for a day that doesn't exist
  if (h < 0 || h > 23) throw new PyError("ValueError", "hour must be in 0..23");
  if (mi < 0 || mi > 59) throw new PyError("ValueError", "minute must be in 0..59");
  if (sec < 0 || sec > 59) throw new PyError("ValueError", "second must be in 0..59");
  let out = `${date}T${two(h)}:${two(mi)}:${two(sec)}`;
  if (tz !== null) {
    if (Math.abs(tz) >= 86400) {
      throw new PyError("ValueError", "offset must be a timedelta strictly between -timedelta(hours=24) and " +
        `timedelta(hours=24), not ${timedeltaRepr(tz)}.`);
    }
    const a = Math.abs(tz);
    out += `${tz < 0 ? "-" : "+"}${two(Math.floor(a / 3600))}:${two(Math.floor((a % 3600) / 60))}`;
    if (a % 60) out += `:${two(a % 60)}`;
  }
  return out;
}
