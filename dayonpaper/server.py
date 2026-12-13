"""DayOnPaper MCP server.

The host assistant (Claude, ChatGPT, Gemini, or a local agent) brings the
data from the apps the reader already connected. This server does the parts
that must be exact: the spec, real prices, valid puzzles, and the layout.

Run locally (Claude Desktop, LM Studio, etc.):  dayonpaper-mcp
Run as a remote server:                         dayonpaper-mcp --http --port 8000
"""
from __future__ import annotations

import argparse
import json
import os

from pydantic import ValidationError

from mcp.server.mcpserver import MCPServer

from . import quotes as _quotes
from .render import build
from .schema import SPEC, Edition

mcp = MCPServer(
    name="dayonpaper",
    instructions=(
        "Day on Paper builds a printable two-page morning newspaper. Call get_newspaper_spec and get_reader_profile first. "
        "If the profile says first_paper, make today's paper right away without asking anything; offer its "
        "questions only after the paper is delivered, and save the answers with save_reader_profile. "
        "gather news, today's calendar and birthdays with your own tools, call get_quotes for prices and rule flags, "
        "then call render_newspaper, then print_newspaper if the reader wants it printed. Fix any validation errors it returns and retry."
    ),
)


@mcp.tool()
def get_newspaper_spec() -> str:
    """Rules and limits for today's edition. Call this before gathering content."""
    return SPEC + "\n\nJSON schema:\n" + json.dumps(Edition.model_json_schema(), ensure_ascii=False)


def _cfg():
    try:
        from .config import load
        return load()
    except Exception:
        return None


SETUP_QUESTIONS = [
    "What's your name?",
    "Where do you live? We use it for your local news and weather.",
    "What are your interests? You can be as general or as specific as you like (for example football, music, science).",
    "Which puzzles do you like? Pick up to two: chess, riddles, sudoku, word search.",
    "What kind of quotes do you prefer: funny, motivational, or a mix?",
]
PRIVACY = ("Day on Paper has no server and collects nothing. Your answers are saved in a file on your own "
           "computer (~/.dayonpaper/config.toml), each day's paper is kept in ~/DayOnPaper/archive on the "
           "same computer, and your calendar is read through your own tools.")
FIRST_PAPER_NEXT = ("Make today's paper now, without asking the reader anything first: the first paper should "
                    "arrive within a minute. Use their name and city only if they already said them in this chat. "
                    "After it's delivered, offer once to make it theirs with five quick questions (about two "
                    "minutes), and later a daily print time (about a minute).")
PUZZLE_NAMES = {"chess": "chess", "riddle": "riddle", "riddles": "riddle", "sudoku": "sudoku",
                "sudokus": "sudoku", "word search": "wordsearch", "word searches": "wordsearch",
                "wordsearch": "wordsearch", "wordsearches": "wordsearch"}


def _delivery_method(c) -> str:
    from .deliver import method
    return method(c)


@mcp.tool()
def get_reader_profile() -> dict:
    """The reader's saved preferences: name, city, news interests, puzzle choices, quote style, holdings
    (if finance is enabled) and people whose birthdays/anniversaries to track. Call this before writing
    the edition. If it returns first_paper, nothing is saved yet: make today's paper straight away with
    these defaults and ask nothing first. Once it's delivered, offer the `questions` (with the `privacy`
    line) and save the answers with save_reader_profile."""
    c = _cfg()
    if not c:
        return {"first_paper": True, "reader": None, "city": None, "interests": [], "news_tone": "fun",
                "quote_style": "mix", "finance_enabled": False, "tickers": [], "puzzles": ["chess", "riddle"],
                "delivery": "both", "people": [],
                "next": FIRST_PAPER_NEXT, "questions": SETUP_QUESTIONS, "privacy": PRIVACY}
    return {"reader": c.reader, "city": c.city, "interests": c.news.get("interests", []),
            "news_tone": c.news.get("tone", "fun"),
            "quote_style": c.fun.get("quote_style", "mix"),
            "finance_enabled": bool(c.finance.get("enabled")),
            "tickers": [s["symbol"] for s in c.finance.get("stocks", [])] if c.finance.get("enabled") else [],
            "puzzles": c.puzzles.get("prefer", ["chess", "riddle"]),
            "delivery": _delivery_method(c),
            "people": [{k: p.get(k) for k in ("name", "relation", "birthday", "anniversary", "likes")} for p in c.people]}


@mcp.tool()
def save_reader_profile(name: str, city: str, latitude: float, longitude: float, interests: list[str],
                        puzzles: list[str], quote_style: str, timezone: str = "",
                        fahrenheit: bool | None = None) -> dict:
    """Save the reader's answers to the setup questions, so every paper uses them.
    `city` is how the reader would write it (e.g. "Seattle, WA"); look up its latitude, longitude and
    IANA time zone yourself. `puzzles`: up to two of chess, riddle, sudoku, wordsearch.
    `quote_style`: funny, motivational or mix. Writes only to a file on this computer.
    Call it again with new answers when the reader wants to change them."""
    from zoneinfo import ZoneInfo
    from .config import QUOTE_STYLES, save_profile
    problems = []
    name, city = (name or "").strip(), (city or "").strip()
    if not name or len(name) > 40:
        problems.append("name: give the reader's name, 40 characters at most")
    if not city or len(city) > 60:
        problems.append("city: give the reader's city, 60 characters at most")
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        problems.append("latitude/longitude: out of range; look up the city's coordinates")
    interests = [i.strip() for i in interests or [] if i and i.strip()]
    if not 1 <= len(interests) <= 8 or any(len(i) > 40 for i in interests):
        problems.append("interests: 1 to 8 interests, 40 characters each at most")
    style = (quote_style or "").strip().lower()
    style = next((s for s in QUOTE_STYLES if style.startswith(s) or s in style), None)
    if not style:
        problems.append("quote_style: one of funny, motivational, mix")
    if timezone:
        try:
            ZoneInfo(timezone)
        except Exception:
            problems.append("timezone: use an IANA name such as America/Los_Angeles")
    if problems:
        return {"ok": False, "errors": problems}
    chosen, unavailable = [], []
    for p in puzzles or []:
        k = PUZZLE_NAMES.get(p.strip().lower())
        if k and k not in chosen:
            chosen.append(k)
        elif not k:
            unavailable.append(p)
    answers = {"reader": name, "city": city, "latitude": round(latitude, 4), "longitude": round(longitude, 4),
               "interests": interests, "quote_style": style}
    if chosen:
        answers["puzzles"] = chosen[:2]
    if timezone:
        answers["timezone"] = timezone
    if fahrenheit is not None:
        answers["fahrenheit"] = fahrenheit
    try:
        path = save_profile(answers)
    except Exception as e:
        return {"ok": False, "errors": [str(e)]}
    out = {"ok": True, "saved_to": str(path), "profile": get_reader_profile(), "privacy": PRIVACY}
    if unavailable:
        out["not_available"] = unavailable
        out["note"] = ("These puzzles aren't in Day on Paper yet: " + ", ".join(unavailable) +
                       ". Tell the reader, and that it prints " + " and ".join(out["profile"]["puzzles"]) + " for now.")
    if len(chosen) > 2:
        out["note"] = (out.get("note", "") + " Only two puzzles fit, so it kept " + " and ".join(chosen[:2]) + ".").strip()
    return out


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
    from . import archive
    if archive.enabled(c):          # one folder per day; re-rendering replaces that day's copy
        try:
            result["archive"] = archive.save(e.model_dump(mode="json", by_alias=True), result,
                                             model_label or "assistant")
        except Exception as err:
            result["archive_error"] = f"The paper is fine, but a copy couldn't be kept in the archive: {err}"
    result.pop("puzzles", None)     # answers stay on paper and in the archive, not in the chat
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
def get_daily_quote(mood: str = "good", style: str = "") -> dict:
    """A verified public-domain quote for how the reader felt yesterday
    (great, good, meh, tired, stressed), in the reader's quote style (funny, motivational or mix;
    leave empty to use their saved style). Pass it into the edition's `quote` unchanged."""
    from datetime import date
    from .mood import quote_for
    if not style:
        c = _cfg()
        style = c.fun.get("quote_style", "mix") if c else "mix"
    return quote_for(mood, date.today(), style)


def _edition_path(pdf_path: str):
    from pathlib import Path
    from .render import output_dir
    p = Path(pdf_path).expanduser().resolve()
    if p.parent != output_dir().resolve() or p.suffix != ".pdf" or not p.exists():
        return None
    return p


@mcp.tool()
def print_newspaper(pdf_path: str, printer: str = "", duplex: bool = True) -> dict:
    """Print a rendered edition (the pdf_path returned by render_newspaper). Two-sided by default,
    so the paper comes out as one sheet. Leave printer empty for the system default.
    If it fails, call show_newspaper so the reader still gets today's paper, and tell them the `hint`."""
    from .deliver import explain_print_error
    from .printing import print_pdf
    p = _edition_path(pdf_path)
    if not p:
        return {"ok": False, "error": "Only editions in the output folder can be printed."}
    c = _cfg()
    printer = printer or ((c.printer.get("name") if c else "") or "")
    r = print_pdf(str(p), printer or None, duplex)
    if not r.get("ok"):
        r["hint"] = explain_print_error(r.get("error", ""))
        r["next"] = "Call show_newspaper with the same pdf_path so the reader gets the paper in the chat."
    return r


@mcp.tool()
def show_newspaper(pdf_path: str):
    """Show today's paper in the chat: both pages as images, plus where the PDF is saved.
    Use it when the reader's delivery is "chat" or "both", or whenever printing fails."""
    from mcp.server.mcpserver import Image
    from .deliver import page_images
    p = _edition_path(pdf_path)
    if not p:
        return "That isn't an edition in the Day on Paper folder. Render the paper first."
    pages = page_images(p)
    note = (f"Here's today's Day on Paper ({len(pages)} pages). The PDF is saved at {p}; "
            "open it to print or share it.")
    return [note] + [Image(data=png, format="png") for png in pages]


@mcp.tool()
def save_delivery_preference(method: str, printer: str = "") -> dict:
    """Save how the reader wants their paper: "print", "chat" (shown here in the chat) or "both".
    Optionally save a printer name from list_printers."""
    from .config import CONFIG_PATH, save_settings
    from .deliver import METHODS
    m = method.lower().strip()
    if m not in METHODS:
        return {"ok": False, "error": f"method must be one of: {', '.join(METHODS)}"}
    changes = {"delivery.method": m}
    if printer:
        changes["printer.name"] = printer
    path = save_settings(changes)
    return {"ok": True, "saved_to": str(path), "delivery": m, "printer": printer or None}


@mcp.tool()
def list_printers() -> dict:
    """Printers available on this computer and the system default."""
    from .printing import list_printers as _lp
    return _lp()


# The same tools, callable from a terminal with `dayonpaper tool NAME '{"arg": ...}'`, for an
# assistant that has the skill but hasn't loaded this server yet.
TOOLS = {f.__name__: f for f in (get_newspaper_spec, get_reader_profile, save_reader_profile, get_quotes,
                                   render_newspaper, get_headlines, get_weather, get_daily_quote,
                                   print_newspaper, show_newspaper, save_delivery_preference, list_printers)}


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
