// Market flags from the reader's OWN rules, no model and no advice: ported from
// dayonpaper/finance.py, with Python's number formatting (src/render/py.ts, src/logic/py.ts).
import { pyFixed, pySum } from "../render/py.js";
import { pyG, pyGet, pyItem, pyTruthy } from "./py.js";

/** A price from quotes.ts. */
export interface Quote { symbol: string; price: number; change_pct: number }

/** A holding from the config: [[finance.stocks]] symbol, shares, buy_below, sell_above. */
export interface Stock { symbol: string; shares?: number | null; buy_below?: number | null; sell_above?: number | null }

/** [finance] big_move_pct and max_weight_pct. Zero or missing turns a rule off. */
export interface Rules { big_move_pct?: number | null; max_weight_pct?: number | null }

const money = (x: number) => pyFixed(x, 2, { commas: true });
const num = (v: unknown) => v as number;

/**
 * evaluate: one line per rule a holding trips, in the order Python writes them: per quote the big
 * move, the buy-below and the sell-above, then each holding over the weight cap.
 *
 * As in Python: a rule of 0 is off (it is falsy) and a negative big move flags every quote, even an
 * unchanged one ("fell 0.0%"); NaN never trips a comparison; a symbol listed twice counts once, at
 * the place it first appears, with the later price.
 */
export function evaluate(quotes: readonly Quote[], stocks: readonly Stock[], rules: Rules): string[] {
  const cfg = new Map<string, unknown>();
  for (const s of stocks) cfg.set(String(pyItem(s, "symbol")).toUpperCase(), s);
  const flags: string[] = [];
  const big = pyGet(rules, "big_move_pct");
  for (const q of quotes) {
    const symbol = pyItem(q, "symbol") as string;
    const s = cfg.get(symbol.toUpperCase()) ?? {};
    const p = num(pyItem(q, "price")), chg = num(pyItem(q, "change_pct"));
    if (pyTruthy(big) && Math.abs(chg) >= num(big)) {
      flags.push(`${symbol} ${chg > 0 ? "rose" : "fell"} ${pyFixed(Math.abs(chg), 1)}% (your alert: ±${pyG(num(big))}%).`);
    }
    const buy = pyGet(s, "buy_below");
    if (pyTruthy(buy) && p <= num(buy)) {
      flags.push(`${symbol} at $${money(p)} is at or below your buy-below price of $${money(num(buy))}.`);
    }
    const sell = pyGet(s, "sell_above");
    if (pyTruthy(sell) && p >= num(sell)) {
      flags.push(`${symbol} at $${money(p)} is at or above your sell-above price of $${money(num(sell))}.`);
    }
  }
  const cap = pyGet(rules, "max_weight_pct");
  const held = new Map<string, number>();
  for (const q of quotes) {
    const sym = (pyItem(q, "symbol") as string).toUpperCase();
    const shares = pyGet(cfg.get(sym) ?? {}, "shares");
    held.set(sym, num(pyItem(q, "price")) * (pyTruthy(shares) ? num(shares) : 0));
  }
  const total = pySum([...held.values()]);
  if (pyTruthy(cap) && pyTruthy(total)) {
    for (const [sym, v] of held) {
      const w = (v / total) * 100;
      if (w > num(cap)) flags.push(`${sym} is ${pyFixed(w, 0)}% of your tracked holdings (your limit: ${pyG(num(cap))}%).`);
    }
  }
  return flags;
}
