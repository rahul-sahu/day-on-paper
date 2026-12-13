"""The local pipeline: gather -> write -> validate -> render -> print."""
from __future__ import annotations

import time as _time
from datetime import datetime
from zoneinfo import ZoneInfo

from datetime import timedelta

from . import archive, calendar_mcp, deliver, finance, llm, mood, occasions, printing, quotes, sources, writer
from .config import Config
from .render import build


def run(cfg: Config, day=None, do_print: bool | None = None, events: list[dict] | None = None,
        yesterday_events: list[dict] | None = None, mood_log=None, weather: dict | None = None,
        birthday_events: list[dict] | None = None, headlines: list[dict] | None = None,
        market: list[dict] | None = None, log=print, open_on_screen: bool = True,
        keep: bool = True) -> dict:
    t0 = _time.time()
    tz = cfg.timezone
    day = day or datetime.now(ZoneInfo(tz)).date()
    log(f"Day on Paper · {day.isoformat()} · {llm.label(cfg.model)}")
    interests = cfg.news.get("interests", [])

    # 1. Gather (code only, no model) ------------------------------------
    if headlines is None:
        h = sources.get_headlines(sources.build_feeds(cfg.news, cfg.city))
        headlines = h["items"]
        for sec, err in h["errors"].items():
            log(f"  ! feed {sec}: {err}")
    log(f"  news: {len(headlines)} headlines · interests: {', '.join(interests) or 'none set'}")

    if weather is None and cfg.latitude is not None:
        weather = sources.get_weather(cfg.latitude, cfg.longitude, cfg.fahrenheit)

    cal = cfg.calendar
    if events is None:
        events = []
        if cal.get("enabled"):
            try:
                events = calendar_mcp.list_events(cal, day, tz)
            except Exception as e:
                log(f"  ! calendar unavailable ({type(e).__name__}: {str(e)[:150]}). Run `dayonpaper doctor`.")
    if birthday_events is None:
        birthday_events = []
        if cal.get("enabled") and cal.get("contact_birthdays"):
            try:
                birthday_events = calendar_mcp.list_events(cal, day, tz, days=16,
                                                           calendars=[calendar_mcp.BIRTHDAYS_CALENDAR])
            except Exception as e:
                log(f"  ! contact birthdays unavailable ({type(e).__name__})")
    if yesterday_events is None:
        yesterday_events = []
        if cal.get("enabled"):
            try:
                yesterday_events = calendar_mcp.list_events(cal, day - timedelta(days=1), tz)
            except Exception:
                pass
    fun = cfg.fun
    feel = mood.yesterday(day, yesterday_events, **({"path": mood_log} if mood_log else {}))
    quote = {**mood.quote_for(feel["mood"], day, fun.get("quote_style", "mix")), "because": feel["because"]} if fun.get("quote", True) else None
    log(f"  mood: {feel['mood']} ({feel['because'] or 'default'})")
    schedule, all_day = calendar_mcp.build_schedule(events, tz, cal.get("skip_keywords", []), day=day)
    log(f"  calendar: {len(schedule)} events, {sum(e['important'] for e in schedule)} marked important")

    occ = occasions.merge(occasions.from_people(cfg.people, day), occasions.from_calendar(birthday_events, day))
    log(f"  occasions: {len(occ)} in the next 15 days")

    fin = cfg.finance
    flags = []
    if fin.get("enabled"):
        stocks = fin.get("stocks", [])
        if market is None:
            q = quotes.get_quotes([s["symbol"] for s in stocks]) if stocks else {"quotes": [], "errors": {}}
            market = q["quotes"]
            for s, err in q["errors"].items():
                log(f"  ! quote {s}: {err}")
        shares = {s["symbol"].upper(): s.get("shares") for s in stocks}
        for m in market:
            if shares.get(m["symbol"]):
                m["shares"] = shares[m["symbol"]]
        flags = finance.evaluate(market, stocks, fin)
        log(f"  markets: {len(market)} quotes, {len(flags)} rule flag(s)")
    else:
        market = []

    # 2. Write (the model's only jobs) -----------------------------------
    news = writer.write_news(cfg.model, headlines, interests, cfg.city, cfg.news.get("tone", "fun"), log=log)
    log(f"  wrote {len(news.get('news_world', []))} international + {len(news.get('news_local', []))} local bites")
    schedule = writer.write_notes(cfg.model, schedule, log=log)
    occ = writer.write_gifts(cfg.model, occ, log=log)
    poem = writer.write_poem(cfg.model, day, fun.get("poem", "haiku"), {
        "date": day.strftime("%A, %B %-d"), "city": cfg.city, "weather": weather,
        "first_meeting": next((e["title"] for e in schedule), None), "meetings_today": len(schedule),
        "birthday_today": next((o["name"] for o in occ if o["days_away"] == 0), None), "yesterday_felt": feel["mood"]})

    draft = {"date": day.isoformat(), "reader": cfg.reader, "city": cfg.city, "weather": weather,
             **{k: news.get(k) for k in writer.NEWS_KEYS}, "schedule": schedule, "all_day": all_day, "quote": quote, "poem": poem,
             "markets": market, "market_flags": flags, "occasions": occ}
    edition = writer.assemble(cfg.model, draft, log)

    # 3. Render; if it spills past two pages, trim the least important news and retry
    prefs = cfg.puzzles.get("prefer", ["chess", "riddle"])
    src = cfg.puzzles.get("chess_source", "builtin")

    def _render():
        return build(edition, llm.label(cfg.model), out=cfg.out, puzzle_prefs=prefs, chess_source=src)

    result = _render()
    while result.get("pages") and result["pages"] > 2 and (edition.news_world or edition.news_local):
        if len(edition.news_world) >= len(edition.news_local):
            edition.news_world = edition.news_world[:-1]
        else:
            edition.news_local = edition.news_local[:-1]
        result = _render()
    log(f"  rendered {result.get('pages')} pages → {result.get('pdf_path') or result['html_path']}")

    # Keep a copy in the archive (a dated folder per day); a problem here never stops the paper
    if keep and archive.enabled(cfg):
        try:
            result["archive"] = archive.save(edition.model_dump(mode="json", by_alias=True), result,
                                             llm.label(cfg.model))
            log(f"  kept in archive: {result['archive']['folder']}")
        except Exception as e:
            log(f"  ! couldn't keep a copy in the archive ({type(e).__name__}: {str(e)[:150]})")
    result.pop("puzzles", None)

    # 4. Deliver: print, and/or open it on screen (the command line's version of "show in chat")
    how = deliver.method(cfg)
    do_print = (cfg.printer.get("enabled", False) and deliver.wants_print(how)) if do_print is None else do_print
    show = deliver.wants_chat(how) and open_on_screen
    if do_print and result.get("pdf_path"):
        p = printing.print_pdf(result["pdf_path"], cfg.printer.get("name") or None, cfg.printer.get("duplex", True))
        if p.get("ok"):
            log(f"  printer: {p.get('job')}")
        else:
            p["hint"] = deliver.explain_print_error(p.get("error", ""))
            log(f"  ! printing failed: {p.get('error')}\n    {p['hint']}")
            show = open_on_screen          # still get today's paper
        result["print"] = p
    if show and result.get("pdf_path"):
        opened = deliver.open_file(result["pdf_path"])
        log(f"  {'opened' if opened else 'saved'}: {result['pdf_path']}")
    log(f"Done in {_time.time() - t0:.0f}s")
    return result
