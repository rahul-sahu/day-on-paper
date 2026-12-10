"""Tear-off coupons for the bottom of page 2."""
from __future__ import annotations

import json
from pathlib import Path

BANK = json.loads((Path(__file__).parent / "data" / "coupons.json").read_text())


def tiny_adventure(day, weather: dict | None = None) -> str:
    gear = (weather or {}).get("gear", [])
    pool = list(BANK["adventures"]["any"])
    if "umbrella" in gear:
        pool += BANK["adventures"]["rainy"] * 2       # weight the weather-matched ones
    elif "sunglasses" in gear:
        pool += BANK["adventures"]["sunny"] * 2
    if "coat" in gear:
        pool += BANK["adventures"]["cold"] * 2
    return pool[(day.toordinal() * 5) % len(pool)]


def compliment(day) -> str:
    c = BANK["compliments"]
    return c[(day.toordinal() * 3) % len(c)]
