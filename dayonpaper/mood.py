"""Yesterday's mood -> today's quote.

Mood comes from (1) what you logged (`dayonpaper mood tired`), or else
(2) how heavy yesterday's calendar was. The paper always says which.
"""
from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from pathlib import Path

from .config import HOME

MOODS = ("great", "good", "meh", "tired", "stressed")
LOG = HOME / "mood.json"
DATA = Path(__file__).parent / "data" / "quotes.json"


def log_mood(mood: str, day: date | None = None, path: Path = LOG) -> str:
    mood = mood.lower().strip()
    if mood not in MOODS:
        raise ValueError(f"mood must be one of: {', '.join(MOODS)}")
    day = day or date.today()
    path.parent.mkdir(parents=True, exist_ok=True)
    data = json.loads(path.read_text()) if path.exists() else {}
    data[day.isoformat()] = mood
    path.write_text(json.dumps(dict(sorted(data.items())[-120:]), indent=1))
    return mood


def logged(day: date, path: Path = LOG) -> str | None:
    if not path.exists():
        return None
    return json.loads(path.read_text()).get(day.isoformat())


def meeting_hours(events: list[dict]) -> float:
    total = 0.0
    for ev in events:
        s, e = (ev.get("start") or {}).get("dateTime"), (ev.get("end") or {}).get("dateTime")
        others = [a for a in ev.get("attendees") or [] if not a.get("self")]
        declined = any(a.get("self") and a.get("responseStatus") == "declined" for a in ev.get("attendees") or [])
        if s and e and others and not declined:
            total += (datetime.fromisoformat(e.replace("Z", "+00:00")) -
                      datetime.fromisoformat(s.replace("Z", "+00:00"))).total_seconds() / 3600
    return total


def yesterday(day: date, yesterday_events: list[dict] | None, path: Path = LOG) -> dict:
    """{'mood', 'because'} — 'because' is printed under the quote."""
    y = day - timedelta(days=1)
    m = logged(y, path)
    if m:
        return {"mood": m, "because": f"You said yesterday felt {m}."}
    if yesterday_events:
        h = meeting_hours(yesterday_events)
        n = sum(1 for ev in yesterday_events if (ev.get("start") or {}).get("dateTime"))
        if h >= 5:
            return {"mood": "tired", "because": f"For yesterday's {h:.0f} hours of meetings."}
        if h >= 3:
            return {"mood": "stressed", "because": f"For a {n}-meeting day yesterday."}
        if h < 1:
            return {"mood": "great", "because": "Yesterday's calendar was wide open."}
    return {"mood": "good", "because": ""}


def quote_for(mood: str, day: date, style: str = "mix") -> dict:
    """A quote for how yesterday felt, in the reader's style: "funny", "motivational" or "mix"."""
    bank = json.loads(DATA.read_text())
    if style in ("funny", "motivational"):
        bank = [q for q in bank if q.get("style") == style] or bank
    pool = [q for q in bank if q["mood"] == mood] or bank
    q = pool[day.toordinal() % len(pool)]
    return {"text": q["text"], "author": q["author"], "work": q["work"]}
