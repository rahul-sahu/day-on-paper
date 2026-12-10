"""DayOnPaper MCP server.

The host assistant (Claude, ChatGPT, Gemini, or a local agent) brings the
data from the apps the reader already connected. This server does the parts
that must be exact: the spec, real prices, valid puzzles, and the layout.

Run locally (Claude Desktop, LM Studio, etc.):  dayonpaper-mcp
Run as a remote server:                         dayonpaper-mcp --http --port 8000
"""
from __future__ import annotations

import argparse
import os

from pydantic import ValidationError

from mcp.server.mcpserver import MCPServer

from . import quotes as _quotes
from .render import build
from .schema import SPEC, Edition

mcp = MCPServer(
    name="dayonpaper",
    instructions=(
        "Day on Paper builds a printable two-page morning newspaper. Call get_newspaper_spec and get_reader_profile first, "
        "gather news, today's calendar and birthdays with your own tools, call get_quotes for prices and rule flags, "
        "then call render_newspaper, then print_newspaper if the reader wants it printed. Fix any validation errors it returns and retry."
    ),
)


@mcp.tool()
def get_newspaper_spec() -> str:
    """Rules and limits for today's edition. Call this before gathering content."""
    return SPEC + "\n\nJSON schema:\n" + str(Edition.model_json_schema())


def _cfg():
    try:
        from .config import load
        return load()
    except Exception:
        return None


@mcp.tool()
def get_reader_profile() -> dict:
    """The reader's saved preferences: city, news interests, puzzle choices, holdings (if finance is
    enabled) and people whose birthdays/anniversaries to track. Call this before writing the edition."""
    c = _cfg()
    if not c:
        return {"note": "No ~/.dayonpaper/config.toml; ask the reader for their city and interests."}
    return {"reader": c.reader, "city": c.city, "interests": c.news.get("interests", []),
            "news_tone": c.news.get("tone", "fun"),
            "finance_enabled": bool(c.finance.get("enabled")),
            "tickers": [s["symbol"] for s in c.finance.get("stocks", [])] if c.finance.get("enabled") else [],
            "puzzles": c.puzzles.get("prefer", ["chess", "riddle"]),
            "people": [{k: p.get(k) for k in ("name", "relation", "birthday", "anniversary", "likes")} for p in c.people]}


@mcp.tool()
def get_quotes(symbols: list[str] | None = None) -> dict:
    """Real latest prices and daily % change, plus `flags` from the reader's own alert rules.
    Pass `quotes` into the edition's `markets` and `flags` into `market_flags` unchanged.
    Never add buy/sell advice of your own."""
    from .finance import evaluate
    c = _cfg()
    stocks = (c.finance.get("stocks", []) if c and c.finance.get("enabled") else [])
    symbols = symbols or [s["symbol"] for s in stocks] or [s for s in os.environ.get("DAYONPAPER_TICKERS", "").split(",") if s]
    q = _quotes.get_quotes(symbols)
    shares = {s["symbol"].upper(): s.get("shares") for s in stocks}
    for x in q["quotes"]:
        if shares.get(x["symbol"]):
            x["shares"] = shares[x["symbol"]]
    q["flags"] = evaluate(q["quotes"], stocks, c.finance if c else {})
    return q


@mcp.tool()
def render_newspaper(edition: dict, model_label: str = "") -> dict:
    """Validate the edition JSON, generate today's puzzles, and write a 2-page HTML + PDF.
    Returns file paths, or a list of validation errors to fix and retry."""
    try:
        e = Edition.model_validate(edition)
    except ValidationError as err:
        return {"ok": False, "errors": [
            {"field": ".".join(str(p) for p in x["loc"]), "problem": x["msg"]} for x in err.errors()]}
    c = _cfg()
    result = build(e, model_label=model_label or "assistant",
                   puzzle_prefs=c.puzzles.get("prefer") if c else None,
                   chess_source=c.puzzles.get("chess_source", "builtin") if c else "builtin")
    if result.get("pages") and result["pages"] > 2:
        result["warning"] = f"Rendered {result['pages']} pages; shorten news summaries or drop a meeting and re-render."
    return {"ok": True, **result}


@mcp.tool()
def get_headlines(feeds: dict[str, str] | None = None) -> dict:
    """Recent headlines from RSS feeds ({section: url}); defaults to a balanced set of major outlets.
    Use when you have no web search, or to ground news bites in real sources."""
    from .sources import get_headlines as _h
    return _h(feeds)


@mcp.tool()
def get_weather(latitude: float, longitude: float, fahrenheit: bool = True) -> dict:
    """Today's forecast plus what to carry (umbrella / jacket / coat / sunglasses).
    Pass the result into the edition's `weather` unchanged."""
    from .sources import get_weather as _w
    return _w(latitude, longitude, fahrenheit) or {"summary": "unavailable"}


@mcp.tool()
def get_daily_quote(mood: str = "good") -> dict:
    """A verified public-domain quote for how the reader felt yesterday
    (great, good, meh, tired, stressed). Pass it into the edition's `quote` unchanged."""
    from datetime import date
    from .mood import quote_for
    return quote_for(mood, date.today())


@mcp.tool()
def print_newspaper(pdf_path: str, printer: str = "", duplex: bool = True) -> dict:
    """Print a rendered edition (the pdf_path returned by render_newspaper). Two-sided by default,
    so the paper comes out as one sheet. Leave printer empty for the system default."""
    from pathlib import Path
    from .printing import print_pdf
    from .render import output_dir
    p = Path(pdf_path).resolve()
    if p.parent != output_dir().resolve() or p.suffix != ".pdf":
        return {"ok": False, "error": "Only editions in the output folder can be printed."}
    return print_pdf(str(p), printer or None, duplex)


@mcp.tool()
def list_printers() -> dict:
    """Printers available on this computer and the system default."""
    from .printing import list_printers as _lp
    return _lp()


def main():
    ap = argparse.ArgumentParser(prog="dayonpaper-mcp")
    ap.add_argument("--http", action="store_true", help="serve over streamable HTTP instead of stdio")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8000)
    a = ap.parse_args()
    if a.http:
        mcp.run("streamable-http", host=a.host, port=a.port)
    else:
        mcp.run("stdio")


if __name__ == "__main__":
    main()
