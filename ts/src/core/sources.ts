// Data the paper needs when no assistant is around to fetch it, ported from dayonpaper/sources.py:
// headlines from RSS and Atom feeds and the weather from Open-Meteo, all free and with no keys.
// Fetching goes through src/core/http.ts; the parsing below is Python's, step by step, and
// test/core.golden.test.ts keeps what it makes of canned answers.
import { pyGet, pyInt, pyItem, pyOr, pyStrip, pyTruthy, pyTypeName } from "../logic/py.js";
import { PyError, pyFixed, pyRound, pyStr } from "../render/py.js";
import { rfc2822ToIso } from "./emaildate.js";
import { get, withParams } from "./http.js";
import { errorText, jsonLoads } from "./py.js";
import { unescape } from "./unescape.js";
import { findAllBelow, findtext, fromstring, type Element } from "./xml.js";

export const UA = { "User-Agent": "Mozilla/5.0 (DayOnPaper; morning newspaper)" };

export const DEFAULT_WORLD_FEEDS: Record<string, string> = {
  "International": "https://feeds.bbci.co.uk/news/world/rss.xml",
  "International/US": "https://feeds.npr.org/1001/rss.xml",
  "International/Business": "https://feeds.bbci.co.uk/news/business/rss.xml",
  "International/Tech": "https://feeds.arstechnica.com/arstechnica/index",
};
export const DEFAULT_FEEDS = DEFAULT_WORLD_FEEDS;

export const FUN_FEEDS: Record<string, string> = {
  "Fun/Good news": "https://www.goodnewsnetwork.org/feed/",
  "Fun/Odd news": "https://rss.upi.com/news/odd_news.rss",
  "Fun/Offbeat": "https://news.google.com/rss/search?q=offbeat+OR+quirky+OR+heartwarming+when:1d&hl=en-US&gl=US&ceid=US:en",
};

/** urllib.parse.quote_plus: letters, digits and _.-~ stay; a space is "+"; the rest is %XX of UTF-8. */
export function quotePlus(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).replace(/%20/g, "+");
}

/** google_news: any topic or place as an RSS feed, no API key. */
export const googleNews = (query: string) => `https://news.google.com/rss/search?q=${quotePlus(query)}+when:1d&hl=en-US&gl=US&ceid=US:en`;

/** build_feeds: section-labelled feeds, International/*, Local/* and Interest/<topic>, plus the fun ones. */
export function buildFeeds(newsCfg: Record<string, unknown> | null | undefined, city: unknown): Record<string, string> {
  const news = pyOr(newsCfg ?? null, {}) as Record<string, unknown>;
  const feeds: Record<string, string> = { ...(pyOr(pyGet(news, "world_feeds"), DEFAULT_WORLD_FEEDS) as Record<string, string>) };
  if (pyTruthy(city)) feeds[`Local/${pyStr(city)}`] = googleNews(String(city));
  (pyOr(pyGet(news, "local_feeds"), []) as string[]).forEach((url, i) => { feeds[`Local/feed${i + 1}`] = url; });
  for (const topic of (pyOr(pyGet(news, "interests"), []) as unknown[]).slice(0, 6)) feeds[`Interest/${pyStr(topic)}`] = googleNews(String(topic));
  if (pyGet(news, "tone", "fun") === "fun") Object.assign(feeds, FUN_FEEDS);
  return feeds;
}

const TAG = /<[^>]+>/g;
const ATOM = "{http://www.w3.org/2005/Atom}";

/** _text: the text with tags dropped and HTML references read, trimmed. */
const text = (s: string | null) => pyStrip(unescape((s ?? "").replace(TAG, "")));
/** Python's `a or b` for findtext results: "" and None both fall through. */
const or = (a: string | null, b: string | null) => (a ? a : b);
const head = (s: string, n: number) => Array.from(s).slice(0, n).join("");

export interface Headline { section: string; source: string; title: string; description: string; published: string }

/** parse_feed: up to `limit` stories from an RSS or Atom feed. Throws ParseError for XML Python refuses. */
export function parseFeed(xmlText: string, section: string, source: string, limit = 8): Headline[] {
  return itemsOf(fromstring(xmlText), section, source, limit);
}

function itemsOf(root: Element, section: string, source: string, limit: number): Headline[] {
  let items = findAllBelow(root, "item");
  if (!items.length) items = findAllBelow(root, `${ATOM}entry`);
  const out: Headline[] = [];
  for (const it of items.slice(0, limit)) {
    let title = text(or(findtext(it, "title"), findtext(it, `${ATOM}title`)));
    let desc = text(or(findtext(it, "description"), findtext(it, `${ATOM}summary`)));
    const outlet = text(findtext(it, "source")) || source;
    if (outlet !== source && title.endsWith(" - " + outlet)) title = title.slice(0, -(" - " + outlet).length);
    if (desc.startsWith(title)) desc = ""; // Google News descriptions just repeat the title
    let pub = or(or(findtext(it, "pubDate"), findtext(it, `${ATOM}updated`)), "")!;
    try {
      pub = rfc2822ToIso(pub);
    } catch {
      // not an RFC 2822 date (Atom's are ISO already): keep it as it is
    }
    if (title) out.push({ section, source: outlet, title, description: head(desc, 400), published: pub });
  }
  return out;
}

/** _source_name: the feed's own title, short, or else its web address without www. or feeds. */
export function sourceName(url: string, channelTitle: string | null): string {
  if (channelTitle) return head(pyStrip(channelTitle.split(" - ")[0]!.split(":")[0]!), 30);
  return new URL(url).hostname.replace(/^www\.|^feeds\./, "");
}

export interface Headlines { items: Headline[]; errors: Record<string, string> }

/** get_headlines: recent headlines from every feed at once, so a slow site costs one timeout. */
export async function getHeadlines(feeds?: Record<string, string> | null, perFeed = 6, timeout = 10): Promise<Headlines> {
  const list = feeds && Object.keys(feeds).length ? feeds : DEFAULT_FEEDS;
  const one = async (section: string, url: string) => {
    const r = await get(url, { headers: UA, timeout, follow: true });
    const root = fromstring(r.text);
    const ch = or(findtext(root, "./channel/title"), findtext(root, `${ATOM}title`));
    return itemsOf(root, section, sourceName(url, ch), perFeed);
  };
  const jobs = Object.entries(list).map(([section, url]) => [section, one(section, url).then(
    (items) => ({ items }), (e: unknown) => ({ error: errorText(e) }))] as const);
  const items: Headline[] = [], errors: Record<string, string> = {};
  for (const [section, job] of jobs) {
    const r = await job;
    if ("items" in r) items.push(...r.items);
    else errors[section] = head(r.error, 200);
  }
  return { items, errors };
}

// ---- weather -------------------------------------------------------------------------------------

export const WMO = new Map<number, string>([[0, "Clear"], [1, "Mostly clear"], [2, "Partly cloudy"], [3, "Overcast"],
  [45, "Fog"], [48, "Fog"], [51, "Drizzle"], [53, "Drizzle"], [55, "Drizzle"], [61, "Light rain"], [63, "Rain"],
  [65, "Heavy rain"], [71, "Light snow"], [73, "Snow"], [75, "Heavy snow"], [80, "Showers"], [81, "Showers"],
  [82, "Heavy showers"], [95, "Thunderstorms"], [96, "Thunderstorms"], [99, "Thunderstorms"]]);
const RAINY = new Set([51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99]);
const SUNNY = new Set([0, 1, 2]);

const isNum = (v: unknown): v is number | boolean => typeof v === "number" || typeof v === "boolean";
const num = (v: number | boolean) => (typeof v === "boolean" ? (v ? 1 : 0) : v);

/** int(x) of a parsed JSON value. */
function pyIntOf(v: unknown): number {
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "number") {
    if (Number.isNaN(v)) throw new PyError("ValueError", "cannot convert float NaN to integer");
    if (!Number.isFinite(v)) throw new PyError("OverflowError", "cannot convert float infinity to integer");
    return Math.trunc(v) || 0;
  }
  if (typeof v === "string") return pyInt(v);
  throw new PyError("TypeError", `int() argument must be a string, a bytes-like object or a real number, not '${pyTypeName(v)}'`);
}

/** round(x) with no digits: an int, ties to even. */
function pyRoundInt(v: unknown): number {
  if (!isNum(v)) throw new PyError("TypeError", `type ${pyTypeName(v)} doesn't define __round__ method`);
  const x = num(v);
  if (Number.isNaN(x)) throw new PyError("ValueError", "cannot convert float NaN to integer");
  if (!Number.isFinite(x)) throw new PyError("OverflowError", "cannot convert float infinity to integer");
  return Number(pyFixed(x, 0)) || 0;
}

/** a >= b in Python, for a parsed JSON value against a number. */
function ge(a: unknown, b: number): boolean {
  if (!isNum(a)) throw new PyError("TypeError", `'>=' not supported between instances of '${pyTypeName(a)}' and 'int'`);
  return num(a) >= b;
}

/** gear: what to take with you. Rules, not a model. */
export function gear(code: number, high: number, rainPct: unknown, uv: unknown, fahrenheit = true): string[] {
  const hiF = fahrenheit ? high : (high * 9) / 5 + 32;
  const out: string[] = [];
  if (ge(pyOr(rainPct, 0), 40) || RAINY.has(code)) out.push("umbrella");
  if (hiF < 45) out.push("coat");
  else if (hiF < 62) out.push("jacket");
  if (SUNNY.has(code) && (uv === null || uv === undefined || ge(uv, 3))) out.push("sunglasses");
  return out;
}

const first = (d: unknown, key: string, fallback: unknown) => pyItem(pyOr(pyGet(d, key), fallback), 0);

/** format_weather: one line, e.g. "Rain · 54°F / 41°F · 80% rain". */
export function formatWeather(payload: unknown, fahrenheit = true): string {
  const d = pyItem(payload, "daily");
  const unit = fahrenheit ? "°F" : "°C";
  const cond = WMO.get(pyIntOf(pyItem(pyItem(d, "weather_code"), 0))) ?? "Mixed";
  const rain = pyItem(pyGet(d, "precipitation_probability_max", [null]), 0);
  const s = `${cond} · ${pyRoundInt(pyItem(pyItem(d, "temperature_2m_max"), 0))}${unit} / ${pyRoundInt(pyItem(pyItem(d, "temperature_2m_min"), 0))}${unit}`;
  return s + (pyTruthy(rain) ? ` · ${pyStr(rain)}% rain` : "");
}

export interface Forecast { summary: string; high: number; low: number; unit: string; rain_pct: unknown; uv: unknown; gear: string[] }

/** forecast: today's summary, high and low, rain chance, UV and what to carry. */
export function forecast(payload: unknown, fahrenheit = true): Forecast {
  const d = pyItem(payload, "daily");
  const code = pyIntOf(pyItem(pyItem(d, "weather_code"), 0));
  const hi = pyRoundInt(pyItem(pyItem(d, "temperature_2m_max"), 0));
  const lo = pyRoundInt(pyItem(pyItem(d, "temperature_2m_min"), 0));
  const rain = first(d, "precipitation_probability_max", [null]);
  const uv = first(d, "uv_index_max", [null]);
  return { summary: WMO.get(code) ?? "Mixed", high: hi, low: lo, unit: fahrenheit ? "F" : "C",
    rain_pct: rain, uv, gear: gear(code, hi, rain, uv, fahrenheit) };
}

const DAILY = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max";

/** get_weather: today's forecast from Open-Meteo, or null if anything goes wrong. */
export async function getWeather(lat: number, lon: number, fahrenheit = true, timeout = 8): Promise<Forecast | null> {
  try {
    const url = withParams("https://api.open-meteo.com/v1/forecast", {
      latitude: lat, longitude: lon, forecast_days: 1, timezone: "auto", daily: DAILY,
      temperature_unit: fahrenheit ? "fahrenheit" : "celsius",
    }, ["latitude", "longitude"]);
    const r = await get(url, { headers: UA, timeout });
    return forecast(jsonLoads(r.text), fahrenheit);
  } catch {
    return null;
  }
}

export interface Place { latitude: number; longitude: number; timezone: string; fahrenheit: boolean }

/** geocode: latitude, longitude, time zone and units for a city name, from Open-Meteo's free geocoder. */
export async function geocode(city: string, timeout = 8): Promise<Place | null> {
  let hit: unknown;
  try {
    const url = withParams("https://geocoding-api.open-meteo.com/v1/search",
      { name: pyStrip(city.split(",")[0]!), count: 1, language: "en", format: "json" });
    const r = await get(url, { headers: UA, timeout });
    hit = pyItem(pyOr(pyGet(jsonLoads(r.text), "results"), [null]), 0);
  } catch {
    return null;
  }
  if (!pyTruthy(hit)) return null;
  // as in Python, a hit without coordinates raises here, outside the try
  const round4 = (v: unknown) => {
    if (!isNum(v)) throw new PyError("TypeError", `type ${pyTypeName(v)} doesn't define __round__ method`);
    return typeof v === "number" && !Number.isInteger(v) ? pyRound(v, 4) : num(v);
  };
  return {
    latitude: round4(pyItem(hit, "latitude")),
    longitude: round4(pyItem(hit, "longitude")),
    timezone: (pyOr(pyGet(hit, "timezone"), "") as string),
    fahrenheit: ["US", "LR", "MM"].includes(pyGet(hit, "country_code") as string),
  };
}
