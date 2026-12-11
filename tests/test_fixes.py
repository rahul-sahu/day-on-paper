"""Regression tests for the bugs fixed after the launch code review."""
import socket
from datetime import date
from pathlib import Path

import pytest

from tests.fakes import HEADLINES
from dayonpaper import calendar_mcp, schedule, writer
from dayonpaper.config import Config
from dayonpaper.forecast import calendar_forecast
from dayonpaper.runner import run
from dayonpaper.schema import Edition, Event

TZ = "America/Los_Angeles"


def _dead_url():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()  # nothing listens here now
    return f"http://127.0.0.1:{port}"


def test_paper_still_prints_when_the_model_is_down(tmp_path):
    cfg = Config(reader="Alex", city="Seattle", output_dir=str(tmp_path),
                 model={"provider": "ollama", "name": "gemma4:e4b", "ollama_url": _dead_url(), "timeout": 2},
                 people=[{"name": "Mom", "birthday": "1962-12-21", "likes": "gardening"}],
                 calendar={"enabled": False}, printer={"enabled": False})
    logs = []
    r = run(cfg, day=date(2026, 12, 10), headlines=HEADLINES, market=[], events=[], birthday_events=[],
            yesterday_events=[], mood_log=tmp_path / "m.json", log=logs.append)
    assert r["pages"] and Path(r["html_path"]).exists()
    assert any("model failed on the news" in l for l in logs)
    assert any("model failed on gift ideas" in l for l in logs)


def test_long_poem_line_is_fitted_not_fatal():
    long_line = "one two three four five six seven eight nine ten eleven twelve"
    draft = {"date": "2026-12-10", "schedule": [], "occasions": [],
             "poem": {"kind": "poem", "title": "Day", "lines": [long_line, "short line here", "and one more"]}}
    ed = writer.assemble({"provider": "demo"}, draft, log=lambda *_: None)
    assert all(len(l.split()) <= 10 for l in ed.poem.lines)


def _ev(i, start, end):
    return {"id": i, "summary": i, "status": "confirmed", "start": {"dateTime": start}, "end": {"dateTime": end},
            "attendees": [{"email": "me@a.com", "self": True}, {"email": "x@a.com"}]}


def test_events_crossing_midnight_use_the_papers_day():
    events = [_ev("late", "2026-12-09T23:00:00-08:00", "2026-12-10T01:00:00-08:00"),   # started yesterday
              _ev("trip", "2026-12-09T09:00:00-08:00", "2026-12-12T17:00:00-08:00"),   # spans several days
              _ev("tonight", "2026-12-10T22:00:00-08:00", "2026-12-11T02:00:00-08:00"),
              _ev("yesterday", "2026-12-09T09:00:00-08:00", "2026-12-09T10:00:00-08:00"),
              _ev("tomorrow", "2026-12-11T09:00:00-08:00", "2026-12-11T10:00:00-08:00")]
    sched, _ = calendar_mcp.build_schedule(events, TZ, [], day=date(2026, 12, 10))
    got = {e["title"]: (e["start"], e["end"]) for e in sched}
    assert got == {"late": ("00:00", "01:00"), "trip": ("00:00", "23:59"), "tonight": ("22:00", "23:59")}


def test_single_digit_hours_sort_correctly():
    ev = Event(start="9:00", end="9:30", title="early")
    assert ev.start == "09:00"
    ed = Edition.model_validate({"date": "2026-12-10", "schedule": [
        {"start": "13:00", "end": "14:00", "title": "late"}, {"start": "9:00", "end": "10:00", "title": "early"}]})
    assert [e.title for e in ed.schedule] == ["early", "late"]
    fc = calendar_forecast(ed.schedule)
    assert fc is not None


@pytest.mark.parametrize("bad", ["6", "25:00", "06:60", "six", ""])
def test_schedule_rejects_bad_times(bad):
    with pytest.raises(schedule.ScheduleError):
        schedule.parse_time(bad)


def test_schedule_explains_itself_off_macos(monkeypatch, tmp_path):
    monkeypatch.setattr(schedule.sys, "platform", "linux")
    monkeypatch.setattr(schedule, "PLIST", tmp_path / "Library" / "LaunchAgents" / "x.plist")
    with pytest.raises(schedule.ScheduleError, match="crontab"):
        schedule.install("06:30", tmp_path / "logs")
    with pytest.raises(schedule.ScheduleError, match="macOS"):
        schedule.uninstall()
    assert not (tmp_path / "Library").exists()   # nothing created on Linux


def test_launchd_job_gets_the_api_key(monkeypatch, tmp_path):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test")
    env = schedule.plist_dict(6, 0, tmp_path)["EnvironmentVariables"]
    assert env["ANTHROPIC_API_KEY"] == "sk-test" and "PATH" in env
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    assert "ANTHROPIC_API_KEY" not in schedule.plist_dict(6, 0, tmp_path)["EnvironmentVariables"]
