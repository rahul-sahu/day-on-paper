"""Setup in small steps: a paper first (step 1), then questions (step 2), then a print time (step 3)."""
import time
import tomllib
from pathlib import Path

import pytest

from dayonpaper import cli, config, sources

ROOT = Path(__file__).parent.parent


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CONFIG_PATH", tmp_path / ".dayonpaper" / "config.toml")
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("DAYONPAPER_OUT", str(tmp_path / "out"))
    return tmp_path


def _no_network(monkeypatch):
    monkeypatch.setattr(sources, "get_headlines", lambda feeds, **k: {"items": [], "errors": {}})
    monkeypatch.setattr(sources, "get_weather", lambda *a, **k: None)


def test_start_makes_a_paper_with_nothing_set_up_and_points_to_step_2(home, monkeypatch, capsys):
    _no_network(monkeypatch)
    t0 = time.monotonic()
    assert cli.main(["start", "--no-open"]) == 0
    assert time.monotonic() - t0 < 60
    out = capsys.readouterr().out
    path = Path(out.split("ready in ")[1].split(": ", 1)[1].splitlines()[0])
    assert path.exists()
    assert "stories are samples" in out and "dayonpaper setup" in out
    if path.suffix == ".html":
        assert "Otters crack the pebble economy" in path.read_text()  # sample stories, not an empty page
    assert not config.CONFIG_PATH.exists()  # step 1 saves nothing


def test_start_uses_real_headlines_when_it_can(home, monkeypatch, capsys):
    item = {"title": "Town builds a library for dogs", "description": "Dogs approve.", "source": "Good News",
            "section": "Fun/Good news"}
    monkeypatch.setattr(sources, "get_headlines", lambda feeds, **k: {"items": [item], "errors": {}})
    monkeypatch.setattr(sources, "get_weather", lambda *a, **k: None)
    assert cli.main(["start", "--no-open"]) == 0
    assert "samples" not in capsys.readouterr().out


def test_setup_asks_the_five_questions_and_points_to_step_3(home, monkeypatch, capsys):
    answers = iter(["Rahul", "Seattle, WA", "football, music and science", "riddles, crossword", "funny"])
    monkeypatch.setattr("builtins.input", lambda prompt="": next(answers))
    monkeypatch.setattr(sources, "geocode", lambda city: {"latitude": 47.6, "longitude": -122.3,
                                                         "timezone": "America/Los_Angeles", "fahrenheit": True})
    assert cli.main(["setup"]) == 0
    out = capsys.readouterr().out
    assert "collects nothing" in out and "dayonpaper schedule" in out
    c = tomllib.loads(config.CONFIG_PATH.read_text())
    assert c["reader"] == "Rahul" and c["latitude"] == 47.6 and c["timezone"] == "America/Los_Angeles"
    assert c["news"]["interests"] == ["football", "music", "science"]
    assert c["puzzles"]["prefer"] == ["riddle"] and c["fun"]["quote_style"] == "funny"


def test_setup_still_saves_when_the_city_cant_be_looked_up(home, monkeypatch, capsys):
    answers = iter(["Ana", "Atlantis", "", "", ""])
    monkeypatch.setattr("builtins.input", lambda prompt="": next(answers))
    monkeypatch.setattr(sources, "geocode", lambda city: None)
    assert cli.main(["setup"]) == 0
    assert "couldn't look up Atlantis" in capsys.readouterr().out
    c = tomllib.loads(config.CONFIG_PATH.read_text())
    assert c["reader"] == "Ana" and c["city"] == "Atlantis" and "latitude" not in c


def test_sample_stories_ship_with_the_package():
    assert len(cli._sample_headlines()) >= 3


def test_skill_makes_the_paper_before_asking_anything():
    skill = (ROOT / "plugin" / "skills" / "day-on-paper" / "SKILL.md").read_text()
    read, offer = skill.index("2. **Read the reader.**"), skill.index("6. **Offer the next step")
    assert "Don't ask anything now" in skill[read:skill.index("3. **Gather today.**")]
    assert "questions" in skill[offer:] and "schedule-day-on-paper" in skill[offer:]
    assert "setup_needed" not in skill


def test_news_feeds_are_fetched_at_the_same_time(monkeypatch):
    import httpx

    def slow(self, url, **k):
        time.sleep(0.5)
        raise httpx.ConnectTimeout("slow site")
    monkeypatch.setattr(httpx.Client, "get", slow)
    t0 = time.monotonic()
    got = sources.get_headlines({f"Feed {i}": f"https://example.com/{i}" for i in range(7)})
    assert time.monotonic() - t0 < 2 and len(got["errors"]) == 7  # not 7 x 0.5 s
