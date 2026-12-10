"""Market flags from the reader's OWN rules. No model, no advice.

Config example:
    [finance]
    enabled = true
    big_move_pct = 5        # flag any holding that moves this much in a day
    max_weight_pct = 30     # flag a holding above this share of tracked value

    [[finance.stocks]]
    symbol = "AMZN"
    shares = 10
    buy_below = 210         # "tell me if it drops below 210"
    sell_above = 260        # "tell me if it rises above 260"
"""
from __future__ import annotations


def evaluate(quotes: list[dict], stocks: list[dict], rules: dict) -> list[str]:
    cfg = {s["symbol"].upper(): s for s in stocks}
    flags = []
    big = rules.get("big_move_pct")
    for q in quotes:
        s = cfg.get(q["symbol"].upper(), {})
        p, chg = q["price"], q["change_pct"]
        if big and abs(chg) >= big:
            flags.append(f"{q['symbol']} {'rose' if chg > 0 else 'fell'} {abs(chg):.1f}% (your alert: ±{big:g}%).")
        if s.get("buy_below") and p <= s["buy_below"]:
            flags.append(f"{q['symbol']} at ${p:,.2f} is at or below your buy-below price of ${s['buy_below']:,.2f}.")
        if s.get("sell_above") and p >= s["sell_above"]:
            flags.append(f"{q['symbol']} at ${p:,.2f} is at or above your sell-above price of ${s['sell_above']:,.2f}.")
    cap = rules.get("max_weight_pct")
    held = {q["symbol"].upper(): q["price"] * (cfg.get(q["symbol"].upper(), {}).get("shares") or 0) for q in quotes}
    total = sum(held.values())
    if cap and total:
        for sym, v in held.items():
            w = v / total * 100
            if w > cap:
                flags.append(f"{sym} is {w:.0f}% of your tracked holdings (your limit: {cap:g}%).")
    return flags
