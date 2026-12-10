"""Birthdays and anniversaries: today and the next N days.

Sources:
  1. [[people]] in config:  name, relation, birthday = "1990-12-18" or "12-18",
     anniversary = "2016-12-20", likes = "gardening, mystery novels, good coffee"
  2. Google Calendar's contact birthdays (optional), via the calendar MCP server.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta


def _parse(s: str) -> tuple[int | None, int, int]:
    s = str(s).strip()
    parts = s.split("-")
    if len(parts) == 3:
        return int(parts[0]), int(parts[1]), int(parts[2])
    return None, int(parts[0]), int(parts[1])


def _next(month: int, day: int, today: date) -> date:
    for y in (today.year, today.year + 1):
        try:
            d = date(y, month, day)
        except ValueError:          # Feb 29 in a non-leap year
            d = date(y, 2, 28)
        if d >= today:
            return d
    return d


def _ordinal(n: int) -> str:
    suf = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suf}"


def from_people(people: list[dict], today: date, horizon: int = 15) -> list[dict]:
    out = []
    for p in people:
        for kind in ("birthday", "anniversary"):
            if not p.get(kind):
                continue
            try:
                year, m, d = _parse(p[kind])
            except Exception:
                continue
            nxt = _next(m, d, today)
            away = (nxt - today).days
            if away > horizon:
                continue
            detail = ""
            if year:
                n = nxt.year - year
                detail = f"turns {n}" if kind == "birthday" else f"{_ordinal(n)} anniversary"
            name = p["name"] if kind == "birthday" else (p.get("anniversary_label") or p["name"])
            out.append({"name": name, "kind": kind, "days_away": away,
                        "when": "Today" if away == 0 else nxt.strftime("%b %-d"),
                        "detail": detail, "likes": p.get("likes", ""), "relation": p.get("relation", "")})
    return sorted(out, key=lambda o: o["days_away"])


def from_calendar(events: list[dict], today: date, horizon: int = 15) -> list[dict]:
    """Google 'Birthdays' calendar events (eventType == 'birthday' or titled '... birthday')."""
    out = []
    for ev in events:
        title = (ev.get("summary") or "").strip()
        if ev.get("eventType") != "birthday" and "birthday" not in title.lower():
            continue
        start = (ev.get("start") or {}).get("date") or ((ev.get("start") or {}).get("dateTime") or "")[:10]
        try:
            d = datetime.strptime(start, "%Y-%m-%d").date()
        except ValueError:
            continue
        away = (d - today).days
        if 0 <= away <= horizon:
            name = title.replace("'s birthday", "").replace("’s birthday", "").replace("Birthday", "").strip(" -:") or title
            out.append({"name": name, "kind": "birthday", "days_away": away,
                        "when": "Today" if away == 0 else d.strftime("%b %-d"), "detail": "", "likes": "", "relation": ""})
    return out


def merge(*lists: list[dict]) -> list[dict]:
    seen, out = set(), []
    for o in sorted((o for l in lists for o in l), key=lambda o: o["days_away"]):
        key = (o["name"].lower(), o["kind"], o["days_away"])
        if key not in seen:
            seen.add(key)
            out.append(o)
    return out
