// get_quotes from dayonpaper/quotes.py: real prices from Yahoo's chart API, one symbol at a time.
// Failed symbols are reported, never guessed. Parsing is src/logic/quotes.ts.
import { parseYahoo, YAHOO, type Quote } from "../logic/quotes.js";
import { pyStrip } from "../logic/py.js";
import { get, withParams } from "./http.js";
import { errorText, jsonLoads } from "./py.js";

export const HEADERS = { "User-Agent": "Mozilla/5.0 (DayOnPaper; +https://github.com/)" };

export interface Quotes { quotes: Quote[]; errors: Record<string, string> }

export async function getQuotes(symbols: readonly string[], timeout = 8): Promise<Quotes> {
  const quotes: Quote[] = [], errors: Record<string, string> = {};
  for (const raw of symbols.slice(0, 12)) {
    const s = pyStrip(raw).toUpperCase();
    if (!s) continue;
    try {
      const url = withParams(YAHOO.replace("{symbol}", encodeURIComponent(s)), { range: "5d", interval: "1d" });
      const r = await get(url, { headers: HEADERS, timeout });
      quotes.push(parseYahoo(s, jsonLoads(r.text)));
    } catch (e) { // network, bad ticker, format change
      errors[s] = Array.from(errorText(e)).slice(0, 200).join("");
    }
  }
  return { quotes, errors };
}
