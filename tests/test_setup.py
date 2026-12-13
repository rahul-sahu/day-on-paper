"""Setup questions: the answers are saved locally and shape every paper."""
import json
import tomllib
from datetime import date
from pathlib import Path

import pytest

from dayonpaper import config, mood, server
from dayonpaper.config import load


@pytest.fixture
def home(tmp_path, monkeypatch):
    path = tmp_path / ".dayonpaper" / "config.toml"
    monkeypatch.setattr(config, "CONFIG_PATH", path)
    return path


ANSWERS = dict(name="Rahul", city="Seattle, WA", latitude=47.6062, longitude=-122.3321,
               interests=["Football", "Music", "Science"], puzzles=["riddles", "chess"],
               quote_style="Give me a mix", timezone="America/Los_Angeles")


def test_first_run_makes_a_paper_first_and_keeps_the_questions_for_after(home):
    p = server.get_reader_profile()
    assert p["first_paper"] is True and len(p["questions"]) == 5
    assert p["reader"] is None and p["puzzles"] and p["quote_style"] == "mix"  # defaults to render with now
    assert "without asking" in p["next"]
    assert p["questions"][0] == "What's your name?"
    assert "no server" in p["privacy"] and "collects nothing" in p["privacy"]


def test_answers_are_saved_and_read_back(home):
    r = server.save_reader_profile(**ANSWERS)
    assert r["ok"] and Path(r["saved_to"]) == home and "not_available" not in r
    p = server.get_reader_profile()
    assert "first_paper" not in p
    assert (p["reader"], p["city"], p["interests"]) == ("Rahul", "Seattle, WA", ["Football", "Music", "Science"])
    assert p["puzzles"] == ["riddle", "chess"] and p["quote_style"] == "mix"
    assert p["people"] == []  # a new file never gets the template's sample birthdays
    c = load(home)
    assert (c.latitude, c.longitude, c.timezone) == (47.6062, -122.3321, "America/Los_Angeles")


def test_saving_over_an_existing_config_keeps_everything_else(home):
    config.init(home)
    r = server.save_reader_profile(**{**ANSWERS, "quote_style": "funny"})
    assert r["ok"]
    text = home.read_text()
    assert "# pick two: chess, riddle, sudoku, wordsearch" in text  # comments survive
    c = load(home)
    assert c.reader == "Rahul" and c.news["interests"] == ["Football", "Music", "Science"]
    assert c.news["tone"] == "fun" and c.calendar["enabled"] and c.people[0]["name"] == "Mom"
    assert c.fun["quote_style"] == "funny" and c.puzzles["chess_source"] == "builtin"
    assert (home.parent / "config.toml.bak").read_text() == config.TEMPLATE


def test_puzzles_it_cannot_make_are_reported_not_saved(home):
    r = server.save_reader_profile(**{**ANSWERS, "puzzles": ["crossword", "Word search", "Sudoku", "chess"]})
    assert r["ok"] and r["not_available"] == ["crossword"]
    assert r["profile"]["puzzles"] == ["wordsearch", "sudoku"]
    assert "crossword" in r["note"] and "Only two puzzles fit" in r["note"]


def test_bad_answers_are_explained_and_nothing_is_written(home):
    r = server.save_reader_profile(**{**ANSWERS, "name": "", "latitude": 200, "interests": [],
                                      "quote_style": "sad", "timezone": "Seattle"})
    assert not r["ok"] and len(r["errors"]) == 5
    assert not home.exists()


def test_names_and_cities_with_accents_round_trip(home):
    r = server.save_reader_profile(**{**ANSWERS, "name": 'José "JJ"', "city": "São Paulo"})
    assert r["ok"]
    c = load(home)
    assert (c.reader, c.city) == ('José "JJ"', "São Paulo")


def test_set_values_adds_missing_sections_and_top_level_keys():
    text = config.set_values("[news]\ntone = \"fun\"\n", {"reader": "A", "news.interests": ["x"], "fun.quote_style": "mix"})
    assert tomllib.loads(text) == {"reader": "A", "news": {"interests": ["x"], "tone": "fun"}, "fun": {"quote_style": "mix"}}


@pytest.mark.parametrize("m", mood.MOODS)
def test_quote_style_picks_matching_quotes_for_every_mood(m):
    bank = json.loads(mood.DATA.read_text())
    for style in ("funny", "motivational"):
        q = mood.quote_for(m, date(2026, 12, 10), style)
        match = next(x for x in bank if x["text"] == q["text"])
        assert match["style"] == style and match["mood"] == m


def test_every_quote_has_a_style_and_fits_the_page():
    bank = json.loads(mood.DATA.read_text())
    assert all(x["style"] in ("funny", "motivational") for x in bank)
    assert all(len(x["text"]) <= 120 for x in bank)


def test_daily_quote_uses_the_saved_style(home):
    server.save_reader_profile(**{**ANSWERS, "quote_style": "funny"})
    bank = {x["text"]: x for x in json.loads(mood.DATA.read_text())}
    assert bank[server.get_daily_quote("stressed")["text"]]["style"] == "funny"
