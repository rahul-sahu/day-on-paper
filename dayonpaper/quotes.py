"""Stock quotes come from code, never from a model, so prices are real."""
from __future__ import annotations

import httpx

YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
HEADERS = {"User-Agent": "Mozilla/5.0 (DayOnPaper; +https://github.com/)"}


def parse_yahoo(symbol: str, payload: dict) -> dict:
    meta = payload["chart"]["result"][0]["meta"]
    price = float(meta["regularMarketPrice"])
    prev = float(meta.get("chartPreviousClose") or meta.get("previousClose") or price)
    change = (price - prev) / prev * 100 if prev else 0.0
    return {"symbol": symbol.upper(), "price": round(price, 2), "change_pct": round(change, 2)}


def get_quotes(symbols: list[str], timeout: float = 8.0) -> dict:
    """Return {'quotes': [...], 'errors': {...}}. Failed symbols are reported, not guessed."""
    quotes, errors = [], {}
    with httpx.Client(headers=HEADERS, timeout=timeout) as client:
        for s in symbols[:12]:
            s = s.strip().upper()
            if not s:
                continue
            try:
                r = client.get(YAHOO.format(symbol=s), params={"range": "5d", "interval": "1d"})
                r.raise_for_status()
                quotes.append(parse_yahoo(s, r.json()))
            except Exception as e:  # network, bad ticker, format change
                errors[s] = f"{type(e).__name__}: {e}"[:200]
    return {"quotes": quotes, "errors": errors}
