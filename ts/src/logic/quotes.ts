// Stock quotes come from code, never from a model, so prices are real: ported from
// dayonpaper/quotes.py. Only the parsing of Yahoo's chart answer for now; fetching comes later.
import { PyError, pyRound } from "../render/py.js";
import { pyFloatOf, pyGet, pyItem, pyOr, pyTruthy } from "./py.js";

export const YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}";

export interface Quote { symbol: string; price: number; change_pct: number }

/**
 * parse_yahoo: today's price and the change since the previous close, both rounded to 2 places.
 * As in Python: a previous close of 0 (or missing) falls back to the other field, then to the
 * price itself, so the change is 0; numbers given as text are read as float() reads them; a
 * missing field raises KeyError, an empty result IndexError.
 */
export function parseYahoo(symbol: string, payload: unknown): Quote {
  const meta = pyItem(pyItem(pyItem(pyItem(payload, "chart"), "result"), 0), "meta");
  const price = pyFloatOf(pyItem(meta, "regularMarketPrice"));
  const prev = pyFloatOf(pyOr(pyOr(pyGet(meta, "chartPreviousClose"), pyGet(meta, "previousClose")), price));
  let change = 0;
  if (pyTruthy(prev)) {
    if (prev === 0) throw new PyError("ZeroDivisionError", "float division by zero"); // unreachable: 0 is falsy
    change = ((price - prev) / prev) * 100;
  }
  return { symbol: symbol.toUpperCase(), price: pyRound(price, 2), change_pct: pyRound(change, 2) };
}
