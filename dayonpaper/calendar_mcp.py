"""Read today's events through an MCP calendar server (default: @cocal/google-calendar-mcp).

Only the read-only `list-events` tool is enabled, so the model can never
create, move or delete anything on your calendar.
"""
from __future__ import annotations

import asyncio
import json
import os
from datetime import datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from mcp import ClientSession
from mcp.client.stdio import StdioServerParameters, stdio_client


async def _list_events(cal: dict, day, tz: str, days: int = 1, calendars: list[str] | None = None) -> list[dict]:
    env = dict(os.environ)
    if cal.get("credentials"):
        env["GOOGLE_OAUTH_CREDENTIALS"] = str(Path(cal["credentials"]).expanduser())
    env["ENABLED_TOOLS"] = "list-events"
    params = StdioServerParameters(command=cal.get("command", "npx"),
                                   args=cal.get("args", ["-y", "@cocal/google-calendar-mcp"]), env=env)
    with open(os.devnull, "w") as devnull:
        async with stdio_client(params, errlog=devnull) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                res = await session.call_tool("list-events", {
                    "calendarId": calendars or cal.get("calendars", ["primary"]),
                    "timeMin": datetime.combine(day, time(0, 0)).strftime("%Y-%m-%dT%H:%M:%S"),
                    "timeMax": datetime.combine(day + timedelta(days=days - 1), time(23, 59, 59)).strftime("%Y-%m-%dT%H:%M:%S"),
                    "timeZone": tz,
                }, read_timeout_seconds=60)
    if getattr(res, "isError", False) or getattr(res, "is_error", False):
        raise RuntimeError(_text(res)[:300])
    return json.loads(_text(res)).get("events", [])


def _text(res) -> str:
    return "".join(getattr(c, "text", "") for c in (res.content or []))


def list_events(cal: dict, day, tz: str, days: int = 1, calendars: list[str] | None = None) -> list[dict]:
    return asyncio.run(_list_events(cal, day, tz, days, calendars))


BIRTHDAYS_CALENDAR = "addressbook#contacts@group.v.calendar.google.com"


# ------------------------------------------------- pick what matters (in code)

def _self_declined(ev) -> bool:
    return any(a.get("self") and a.get("responseStatus") == "declined" for a in ev.get("attendees") or [])


def _domain(email: str) -> str:
    return email.split("@")[-1].lower() if "@" in email else ""


def build_schedule(events: list[dict], tz: str, skip_keywords: list[str], max_important: int = 3):
    """Every timed event for the day view; code (not the model) marks up to 3 as important.
    Returns (schedule, all_day)."""
    zone = ZoneInfo(tz)
    skip = [k.lower() for k in skip_keywords]
    schedule, all_day = [], []
    for ev in events:
        title = (ev.get("summary") or "(untitled)").strip()
        if ev.get("status") == "cancelled" or _self_declined(ev) or ev.get("eventType") == "birthday":
            continue
        start, end = (ev.get("start") or {}).get("dateTime"), (ev.get("end") or {}).get("dateTime")
        if not start:
            all_day.append(title)
            continue
        s_dt = datetime.fromisoformat(start.replace("Z", "+00:00")).astimezone(zone)
        e_dt = datetime.fromisoformat(end.replace("Z", "+00:00")).astimezone(zone) if end else s_dt + timedelta(minutes=30)
        people = [a for a in ev.get("attendees") or [] if not a.get("self") and not a.get("resource")]
        me = next((a.get("email", "") for a in ev.get("attendees") or [] if a.get("self")), "")
        external = sum(1 for a in people if _domain(a.get("email", "")) not in ("", _domain(me)))
        routine = any(k in title.lower() for k in skip)
        score = len(people) + 3 * external + (2 if ev.get("description") else 0) + (0 if ev.get("recurringEventId") else 1)
        schedule.append({
            "id": ev.get("id", ""), "start": s_dt.strftime("%H:%M"),
            "end": (e_dt if e_dt.date() == s_dt.date() else s_dt.replace(hour=23, minute=59)).strftime("%H:%M"),
            "title": title, "with": [a.get("displayName") or a.get("email", "").split("@")[0] for a in people][:4],
            "description": (ev.get("description") or "")[:800], "location": ev.get("location") or "",
            "score": -99 if (routine or not people) else score, "important": False})
    for e in sorted(schedule, key=lambda e: -e["score"])[:max_important]:
        if e["score"] >= 2:   # a real meeting: at least a couple of people, or an agenda
            e["important"] = True
    return sorted(schedule, key=lambda e: e["start"]), all_day
