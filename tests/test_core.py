import json
from datetime import date
from pathlib import Path

import chess

from dayonpaper import finance, occasions, puzzles
from dayonpaper.quotes import parse_yahoo
from dayonpaper.render import day_bar
from dayonpaper.schema import Edition
from dayonpaper.server import render_newspaper

SAMPLE = json.loads((Path(__file__).parent.parent / "examples" / "sample_edition.json").read_text())
BANK = json.loads((Path(puzzles.__file__).parent / "data" / "chess_puzzles.json").read_text())


def test_every_chess_puzzle_has_exactly_one_solution():
    import sys
    sys.path.insert(0, str(Path(__file__).parent.parent / "tools"))
    from gen_chess import forces_mate_in_two, mates_in_one
    for p in BANK:
        b = chess.Board(p["fen"])
        if p["mate_in"] == 1:
            assert len(mates_in_one(b)) == 1, p["fen"]
        else:
            assert not mates_in_one(b)
            assert sum(forces_mate_in_two(b, m) for m in b.legal_moves) == 1, p["fen"]


def test_chess_and_riddle_by_preference():
    ps = puzzles.todays_puzzles(date(2026, 12, 10), ["chess", "riddle"])
    assert [p["kind"] for p in ps] == ["chess", "riddle"]
    assert ps[0]["svg"].startswith("<svg") and "mate in 2" in ps[0]["prompt"] and ps[0]["answer"]
    assert ps[1]["answer"]
    assert "mate in 1" in puzzles.todays_puzzles(date(2026, 12, 14), ["chess"])[0]["prompt"]  # easier Monday


def test_sudoku_has_unique_solution():
    for d in ("easy", "medium", "hard"):
        s = puzzles.sudoku(20261210, d)
        assert puzzles._count_solutions([r[:] for r in s["puzzle"]]) == 1


def test_market_rules_never_advise_only_flag():
    q = [{"symbol": "AMZN", "price": 205.0, "change_pct": -6.0}, {"symbol": "NVDA", "price": 100.0, "change_pct": 0.5}]
    flags = finance.evaluate(q, [{"symbol": "AMZN", "shares": 10, "buy_below": 210}, {"symbol": "NVDA", "shares": 1}],
                             {"big_move_pct": 5, "max_weight_pct": 50})
    assert any("fell 6.0%" in f for f in flags) and any("buy-below" in f for f in flags) and any("95%" in f for f in flags)
    assert not any(w in " ".join(flags).lower() for w in ("you should", "recommend", "buy now", "sell now"))


def test_occasions_today_upcoming_and_ages():
    people = [{"name": "Mom", "birthday": "1962-12-21"}, {"name": "Lena", "birthday": "12-10"},
              {"name": "P & A", "anniversary": "2018-12-14"}, {"name": "Far", "birthday": "03-01"},
              {"name": "Leap", "birthday": "2000-02-29"}]
    o = occasions.from_people(people, date(2026, 12, 10))
    assert [(x["name"], x["when"], x["detail"]) for x in o] == [
        ("Lena", "Today", ""), ("P & A", "Dec 14", "8th anniversary"), ("Mom", "Dec 21", "turns 64")]
    assert occasions.from_people(people, date(2027, 2, 27))[0]["name"] == "Leap"  # Feb 29 -> Feb 28


def test_day_bar_stacks_overlaps_in_lanes():
    e = Edition.model_validate(SAMPLE)
    lanes = {b["e"].title: b["lane"] for b in day_bar(e.schedule)["blocks"]}
    assert lanes["Q1 launch plan review"] != lanes["Partner pricing sync"]
    assert lanes["Team standup"] == 0 and lanes["Lunch"] == 0


def test_calendar_forecast_is_computed_from_the_schedule():
    from dayonpaper.forecast import calendar_forecast
    from dayonpaper.schema import Event
    ev = lambda s, t, w=("A",): Event(start=s, end=t, title="x", **{"with": list(w)})
    heavy = calendar_forecast([ev("09:00", "10:00"), ev("10:00", "11:00"), ev("11:05", "12:00"),
                               ev("13:00", "15:00"), ev("15:00", "17:00")])
    assert heavy["condition"] == "Severe calendar warning" and heavy["meeting_hours"] == 6.9
    assert "Heaviest front 9:00a–12:00p: 3 meetings back to back." in heavy["details"]
    assert "Clearing after 5:00p." in heavy["details"]
    clear = calendar_forecast([])
    assert clear["condition"] == "Clear skies" and clear["details"] == ["Best window for focus: 9:00a–6:00p (9h)."]
    focus = calendar_forecast([Event(start="09:00", end="17:00", title="Focus block")])
    assert focus["meetings"] == 0 and focus["details"] == ["Best window for focus: 9:00a–6:00p (9h)."]
    packed = calendar_forecast([ev(f"{h:02d}:00", f"{h + 1:02d}:00") for h in range(9, 18)])
    assert "No focus window over 45 minutes. Protect tomorrow." in packed["details"]


def test_coupons_match_the_weather():
    from dayonpaper import coupons
    rainy = {coupons.tiny_adventure(date(2026, 12, d), {"gear": ["umbrella"]}) for d in range(1, 29)}
    assert rainy & set(coupons.BANK["adventures"]["rainy"])
    assert not rainy & set(coupons.BANK["adventures"]["sunny"])
    assert coupons.compliment(date(2026, 12, 10)) in coupons.BANK["compliments"]


def test_quote_parsing():
    q = parse_yahoo("amzn", {"chart": {"result": [{"meta": {"regularMarketPrice": 110, "chartPreviousClose": 100}}]}})
    assert q == {"symbol": "AMZN", "price": 110.0, "change_pct": 10.0}


def test_validation_errors_are_actionable():
    bad = json.loads(json.dumps(SAMPLE))
    bad["news_world"][0]["summary"] = "word " * 50
    bad["schedule"][0]["start"] = "9am"
    r = render_newspaper(bad)
    fields = {e["field"] for e in r["errors"]}
    assert not r["ok"] and {"news_world.0.summary", "schedule.0.start"} <= fields


def test_sample_renders_two_pages_with_upside_down_answers(tmp_path, monkeypatch):
    monkeypatch.setenv("DAYONPAPER_OUT", str(tmp_path))
    monkeypatch.setenv("HOME", str(tmp_path))  # no user config
    r = render_newspaper(SAMPLE, "test")
    assert r["ok"] and r["pages"] == 2
    html = Path(r["html_path"]).read_text()
    assert "rotate(180deg)" in html and "your alert" in html and "To Do" in html


def test_gear_rules():
    from dayonpaper.sources import gear
    assert gear(80, 46, 80, 1) == ["umbrella", "jacket"]          # Seattle in December
    assert gear(0, 78, 0, 7) == ["sunglasses"]                      # sunny summer day
    assert gear(71, 30, 70, 1) == ["umbrella", "coat"]             # snow day: coat, not jacket
    assert gear(2, 12, 10, 4, fahrenheit=False) == ["jacket", "sunglasses"]


def test_mood_logged_beats_calendar_and_quote_matches(tmp_path):
    from dayonpaper import mood
    log = tmp_path / "mood.json"
    heavy = [{"start": {"dateTime": f"2026-12-09T{9+i:02d}:00:00-08:00"}, "end": {"dateTime": f"2026-12-09T{10+i:02d}:00:00-08:00"},
              "attendees": [{"self": True}, {"email": "x@y.com"}]} for i in range(6)]
    assert mood.yesterday(date(2026, 12, 10), heavy, log)["mood"] == "tired"           # inferred
    mood.log_mood("great", date(2026, 12, 9), log)
    y = mood.yesterday(date(2026, 12, 10), heavy, log)
    assert y == {"mood": "great", "because": "You said yesterday felt great."}           # what you said wins
    bank = json.loads((Path(mood.__file__).parent / "data" / "quotes.json").read_text())
    assert mood.quote_for("tired", date(2026, 12, 10))["text"] in [q["text"] for q in bank if q["mood"] == "tired"]
    assert {q["mood"] for q in bank} == set(mood.MOODS)


def test_haiku_checker_and_bundled_haiku():
    from dayonpaper.writer import is_haiku
    bank = json.loads((Path(puzzles.__file__).parent / "data" / "haiku.json").read_text())
    assert all(is_haiku(h) for h in bank)
    assert not is_haiku(["this line is far too long for any haiku at all", "short", "lines"])


def test_page_one_order_gratitude_then_day_then_news(tmp_path, monkeypatch):
    monkeypatch.setenv("DAYONPAPER_OUT", str(tmp_path))
    monkeypatch.setenv("HOME", str(tmp_path))
    html = Path(render_newspaper(SAMPLE, "test")["html_path"]).read_text()
    p1 = html[:html.index("Birthdays &amp; Anniversaries")]
    order = [p1.index(x) for x in ("What are you grateful for today?", "Calendar forecast", "Q1 launch plan review", "International")]
    assert order == sorted(order)
    assert 'class="top"' not in html and "how was today" not in html.lower()          # removed
    assert "Rest is not idleness." in p1 and "6 hours of meetings" in p1
    assert "Tiny adventure" in html and "Compliment coupon" in html
    assert html.index("Compliment coupon") < html.index('class="answers"')            # coupons above the answers
    assert "Umbrella" in html and "one umbrella opens wide" in html


def test_stored_puzzles_are_plain_json_and_chess_keeps_its_position():
    from datetime import date as _date
    pz = puzzles.todays_puzzles(_date(2026, 12, 15), ["chess", "sudoku"])
    kept = puzzles.stored(pz)
    assert json.loads(json.dumps(kept)) == kept                    # nothing that can't go in edition.json
    c = kept[0]
    assert c["kind"] == "chess" and "svg" not in c and "svg" in pz[0]
    board = chess.Board(c["fen"])                                  # the board can be drawn again from this
    assert c["orientation"] == ("white" if board.turn == chess.WHITE else "black")
    assert kept[1]["kind"] == "sudoku" and kept[1]["grid"] == pz[1]["grid"]


def test_render_keeps_puzzles_in_the_archive_but_not_in_the_tool_result(tmp_path, monkeypatch):
    monkeypatch.setenv("DAYONPAPER_OUT", str(tmp_path))
    monkeypatch.setenv("HOME", str(tmp_path))  # no user config
    r = render_newspaper(SAMPLE, "test")
    assert r["ok"] and "puzzles" not in r                          # answers don't go back to the chat
    rec = json.loads((Path(r["archive"]["folder"]) / "edition.json").read_text())
    assert rec["format"] == 2 and [p["kind"] for p in rec["puzzles"]] == ["chess", "riddle"]
    assert all(p["answer"] for p in rec["puzzles"])
