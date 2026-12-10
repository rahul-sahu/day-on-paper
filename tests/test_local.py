import sys
from datetime import date
from pathlib import Path

from tests.fakes import HEADLINES, _Ollama, start_fake_ollama
from dayonpaper import calendar_mcp, printing, sources
from dayonpaper.config import Config
from dayonpaper.runner import run

HERE = Path(__file__).parent
RSS = """<?xml version="1.0"?><rss><channel><title>BBC News - World</title>
<item><title>Deal &amp; talks</title><description>&lt;p&gt;Leaders agree.&lt;/p&gt;</description>
<pubDate>Thu, 10 Dec 2026 06:00:00 GMT</pubDate></item></channel></rss>"""


def test_rss_parsing():
    items = sources.parse_feed(RSS, "World", "BBC News")
    assert items[0]["title"] == "Deal & talks" and items[0]["description"] == "Leaders agree."


def test_weather_format():
    s = sources.format_weather({"daily": {"weather_code": [80], "temperature_2m_max": [46.4],
                                          "temperature_2m_min": [38.6], "precipitation_probability_max": [80]}})
    assert s == "Showers · 46°F / 39°F · 80% rain"


def test_print_command_is_duplex_letter():
    cmd = printing.build_command("/x/p.pdf", "HP_LaserJet")
    assert "sides=two-sided-long-edge" in cmd and ["-d", "HP_LaserJet"] == cmd[cmd.index("-d"):cmd.index("-d") + 2]


def _cal_cfg():
    return {"enabled": True, "command": sys.executable, "args": [str(HERE / "fakes.py")],
            "calendars": ["primary"], "skip_keywords": ["focus"]}


def test_calendar_over_mcp_builds_day_view():
    events = calendar_mcp.list_events(_cal_cfg(), date(2026, 12, 10), "America/Los_Angeles")
    schedule, all_day = calendar_mcp.build_schedule(events, "America/Los_Angeles", ["focus", "lunch", "standup"])
    titles = [e["title"] for e in schedule]
    assert all_day == ["Holiday party"]
    assert "Vendor call" not in titles                     # declined
    assert "Focus block" in titles                         # shown on the day view...
    important = [e["title"] for e in schedule if e["important"]]
    assert "Focus block" not in important and "Team standup" not in important   # ...but never important
    assert important == ["Q1 launch plan review", "Partner pricing sync", "Interview loop debrief"]
    assert schedule[0]["start"] == "09:00"


def test_contact_birthdays_via_calendar():
    from dayonpaper import occasions
    ev = calendar_mcp.list_events(_cal_cfg(), date(2026, 12, 10), "America/Los_Angeles", days=16,
                                  calendars=[calendar_mcp.BIRTHDAYS_CALENDAR])
    o = occasions.from_calendar(ev, date(2026, 12, 10))
    assert [(x["name"], x["when"]) for x in o] == [("Lena", "Today"), ("Theo", "Dec 19")]


def test_full_local_pipeline_with_repair(tmp_path):
    url, srv = start_fake_ollama()
    try:
        cal = {**_cal_cfg(), "contact_birthdays": True, "skip_keywords": ["focus", "lunch", "standup"]}
        cfg = Config(reader="Alex", city="Seattle", output_dir=str(tmp_path),
                     model={"provider": "ollama", "name": "gemma4:e4b", "ollama_url": url},
                     news={"interests": ["space", "animals"], "tone": "fun"},
                     finance={"enabled": True, "big_move_pct": 5, "stocks": [{"symbol": "AMZN", "shares": 10}]},
                     people=[{"name": "Mom", "birthday": "1962-12-21", "likes": "gardening, mystery novels"}],
                     calendar=cal, printer={"enabled": False})
        logs = []
        r = run(cfg, day=date(2026, 12, 10), headlines=HEADLINES, mood_log=tmp_path / "none.json",
                weather={"summary": "Showers", "high": 46, "low": 39, "rain_pct": 80, "gear": ["umbrella", "jacket"]},
                market=[{"symbol": "AMZN", "price": 231.4, "change_pct": -5.5}], log=logs.append)
        assert r["pages"] == 2 and Path(r["pdf_path"]).exists()
        assert any("asking model to fix" in l for l in logs)
        assert all(c["format"] for c in _Ollama.calls)                     # schema-constrained every call
        user_msg = next(c for c in _Ollama.calls if "news_world" in c["format"]["properties"])["messages"][1]["content"]
        assert "interests: space, animals" in user_msg                       # interests reach the editor
        system = next(c for c in _Ollama.calls if "news_world" in c["format"]["properties"])["messages"][0]["content"]
        assert "FUN paper" in system                                         # tone reaches the editor
        html = Path(r["html_path"]).read_text()
        for s in ("Q1 launch plan review", "Holiday party", "Lena", "Theo", "turns 64", "herb garden",
                  "AMZN fell 5.5%", "Chess", "Riddle", "rotate(180deg)",
                  "6 hours of meetings", "Umbrella by the door", "Rain at Ten", "grateful for today",
                  "Calendar forecast", "Tiny adventure", "Compliment coupon"):
            assert s in html, s
    finally:
        srv.shutdown()


def test_demo_mode_needs_nothing(tmp_path):
    cfg = Config(output_dir=str(tmp_path / "new" / "folder"), model={"provider": "demo"})  # must create it
    r = run(cfg, day=date(2026, 12, 10), headlines=HEADLINES, market=[], events=[], birthday_events=[],
            yesterday_events=[], mood_log=tmp_path / "m.json", log=lambda *_: None)
    assert r["pages"] == 2
