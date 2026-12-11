"""Your calendar, reported like the weather. Computed from the schedule, never written by a model,
so it can't invent a meeting."""
from __future__ import annotations


def _m(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def _t(mins: int) -> str:
    h, m = divmod(mins, 60)
    return f"{(h % 12) or 12}:{m:02d}" + ("a" if h < 12 else "p")


def _dur(mins: int) -> str:
    h, m = divmod(mins, 60)
    return f"{h}h {m}m" if h and m else (f"{h}h" if h else f"{m}m")


FOCUS_WORDS = ("focus", "deep work", "heads down", "heads-down", "no meetings")

CONDITIONS = [  # (max meeting hours, condition, one-liner)
    (0.01, "Clear skies", "Not a meeting in sight. Visibility: unlimited."),
    (2, "Mostly sunny", "A few scattered meetings; plenty of blue sky between them."),
    (4, "Partly cloudy", "Steady meetings, with sunny breaks if you guard them."),
    (6, "Heavy meeting front", "Back-to-backs rolling in. Pack snacks."),
    (99, "Severe calendar warning", "Seek shelter between meetings. Hydrate."),
]


def calendar_forecast(schedule, day_start: int = 9 * 60, day_end: int = 18 * 60) -> dict:
    """schedule: Event-like objects with .start/.end ('HH:MM') and .with_ (attendees)."""
    meetings = sorted([e for e in schedule if getattr(e, "with_", None)], key=lambda e: _m(e.start))
    # your own focus blocks are focus time, not busy time
    busy = sorted([e for e in schedule if not any(k in e.title.lower() for k in FOCUS_WORDS)], key=lambda e: _m(e.start))
    hours = sum(_m(e.end) - _m(e.start) for e in meetings) / 60
    cond, line = next((c, l) for h, c, l in CONDITIONS if hours <= h)
    details = []

    # heaviest front: longest run of meetings with <=10 min gaps
    best, run = [], []
    for e in meetings:
        if run and _m(e.start) - max(_m(x.end) for x in run) > 10:
            run = []
        run.append(e)
        if len(run) > len(best) or (len(run) == len(best) and run and
                                    max(_m(x.end) for x in run) - _m(run[0].start) > (max(_m(x.end) for x in best) - _m(best[0].start) if best else 0)):
            best = list(run)
    if len(best) >= 2:
        details.append(f"Heaviest front {_t(_m(best[0].start))}–{_t(max(_m(x.end) for x in best))}: "
                       f"{len(best)} meetings back to back.")

    # clearing
    if meetings:
        last = max(_m(e.end) for e in meetings)
        details.append("Clears by lunch; afternoon looks bright." if last <= 12 * 60 + 30 else f"Clearing after {_t(last)}.")

    # best focus window inside working hours
    t, gaps = day_start, []
    for e in busy:
        s, f = _m(e.start), _m(e.end)
        if f <= day_start or s >= day_end:
            continue
        if s - t >= 45:
            gaps.append((t, s))
        t = max(t, f)
    if day_end - t >= 45:
        gaps.append((t, day_end))
    if gaps:
        a, b = max(gaps, key=lambda g: g[1] - g[0])
        details.append(f"Best window for focus: {_t(a)}–{_t(b)} ({_dur(b - a)}).")
    elif busy:
        details.append("No focus window over 45 minutes. Protect tomorrow.")

    return {"condition": cond, "line": line, "details": details[:3], "meeting_hours": round(hours, 1),
            "meetings": len(meetings)}
