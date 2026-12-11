"""The newspaper contract.

Any model (Claude, ChatGPT, Gemini, or a local model) fills this schema.
Limits are enforced here, not in prompts, so every model produces a paper
that fits on two pages.
"""
from __future__ import annotations

import re
from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

MAX_WORLD = 8
MAX_LOCAL = 4
HHMM = re.compile(r"^([01]?\d|2[0-3]):[0-5]\d$")


def _words(text: str) -> int:
    return len((text or "").split())


def _cap_words(limit: int):
    def check(v):
        if v and _words(v) > limit:
            raise ValueError(f"must be {limit} words or fewer (got {_words(v)}); shorten it")
        return v
    return check


class NewsBite(BaseModel):
    headline: str = Field(description="Max 10 words.")
    summary: str = Field(description="One or two sentences, max 35 words.")
    source: str = Field(description="Publication name, e.g. 'Reuters'.")
    topic: str = Field(default="", description="Short label, ideally one of the reader's interests, e.g. 'AI'.")

    _h = field_validator("headline")(_cap_words(10))
    _s = field_validator("summary")(_cap_words(35))


class Event(BaseModel):
    start: str = Field(description="24-hour local time 'HH:MM'.")
    end: str = Field(description="24-hour local time 'HH:MM'.")
    title: str
    important: bool = False
    with_: list[str] = Field(default_factory=list, alias="with", description="Key attendees, max 4.")
    note: str = Field(default="", description="Only for important meetings: why it matters / what to prepare. Max 25 words.")

    model_config = {"populate_by_name": True}

    _n = field_validator("note")(_cap_words(25))

    @field_validator("start", "end")
    @classmethod
    def _time(cls, v):
        if not HHMM.match(v):
            raise ValueError("use 24-hour 'HH:MM', e.g. '09:30' or '14:00'")
        h, m = v.split(":")
        return f"{int(h):02d}:{m}"  # '9:00' -> '09:00', so times sort correctly as text

    @field_validator("with_")
    @classmethod
    def _with(cls, v):
        return v[:4]


class Quote(BaseModel):
    symbol: str
    price: float
    change_pct: float
    shares: Optional[float] = None


class Occasion(BaseModel):
    name: str
    kind: Literal["birthday", "anniversary"]
    when: str = Field(description="'Today' or a short date like 'Dec 18'.")
    days_away: int = 0
    detail: str = Field(default="", description="e.g. 'turns 34' or '10th anniversary'.")
    gift_idea: str = Field(default="", description="Max 14 words, based on what they like.")

    _g = field_validator("gift_idea")(_cap_words(14))


class Weather(BaseModel):
    summary: str = ""
    high: Optional[float] = None
    low: Optional[float] = None
    unit: str = "F"
    rain_pct: Optional[int] = None
    uv: Optional[float] = None
    gear: list[Literal["umbrella", "jacket", "coat", "sunglasses"]] = Field(default_factory=list)


class DailyQuote(BaseModel):
    text: str
    author: str
    work: str = ""
    because: str = Field(default="", description="Why this quote, e.g. 'For yesterday's 6 hours of meetings.'")


class Poem(BaseModel):
    kind: Literal["haiku", "poem"] = "haiku"
    title: str = ""
    lines: list[str]

    @field_validator("lines")
    @classmethod
    def _lines(cls, v):
        v = [l.strip() for l in v if l.strip()]
        if not 3 <= len(v) <= 6:
            raise ValueError("3 to 6 lines")
        for l in v:
            if _words(l) > 10:
                raise ValueError(f"line too long ({_words(l)} words, max 10): {l!r}")
        return v


class Edition(BaseModel):
    date: date
    reader: Optional[str] = None
    city: Optional[str] = None
    weather: Optional[Weather] = Field(default=None, description="From get_weather, unchanged.")
    quote: Optional[DailyQuote] = Field(default=None, description="From get_daily_quote. Shown under the top headline.")
    poem: Optional[Poem] = Field(default=None, description="An ORIGINAL haiku (5-7-5) or short poem about the reader's day.")
    lead_note: Optional[str] = Field(default=None, description="One line on the day's biggest story. Max 25 words.")
    news_world: list[NewsBite] = Field(default_factory=list, description=f"International, up to {MAX_WORLD}, interests first.")
    news_local: list[NewsBite] = Field(default_factory=list, description=f"Local to the reader's city, up to {MAX_LOCAL}.")
    schedule: list[Event] = Field(default_factory=list, description="ALL of today's timed events, for the day view.")
    all_day: list[str] = Field(default_factory=list, description="All-day events, e.g. 'Holiday party'.")
    markets: list[Quote] = Field(default_factory=list, description="From get_quotes. Never invent prices.")
    market_flags: list[str] = Field(default_factory=list, description="From get_quotes (the reader's own rules). Never add advice.")
    occasions: list[Occasion] = Field(default_factory=list, description="Birthdays/anniversaries today and in the next 15 days.")
    puzzle_words: list[str] = Field(default_factory=list, description="Only used if the reader likes word searches.")

    _ln = field_validator("lead_note")(_cap_words(25))

    @field_validator("weather", mode="before")
    @classmethod
    def _weather(cls, v):
        return {"summary": v} if isinstance(v, str) else v

    @field_validator("news_world")
    @classmethod
    def _w(cls, v):
        if len(v) > MAX_WORLD:
            raise ValueError(f"at most {MAX_WORLD} international bites (got {len(v)}); keep the best")
        return v

    @field_validator("news_local")
    @classmethod
    def _l(cls, v):
        if len(v) > MAX_LOCAL:
            raise ValueError(f"at most {MAX_LOCAL} local bites (got {len(v)}); keep the best")
        return v

    @field_validator("schedule")
    @classmethod
    def _s(cls, v):
        if sum(e.important for e in v) > 3:
            raise ValueError("mark at most 3 events as important")
        return sorted(v, key=lambda e: e.start)[:14]

    @field_validator("market_flags")
    @classmethod
    def _f(cls, v):
        return v[:4]

    @field_validator("occasions")
    @classmethod
    def _o(cls, v):
        return sorted(v, key=lambda o: o.days_away)[:6]


SPEC = f"""\
Day on Paper edition spec. Gather today's data with your own tools (calendar,
contacts, web search), then call render_newspaper with JSON matching the schema.

- news_world (up to {MAX_WORLD}) and news_local (up to {MAX_LOCAL}, reader's city):
  favor the reader's interests (see get_reader_profile). If news_tone is "fun", lead with
  quirky, surprising, uplifting stories (at most 2 serious ones); playful headlines, exact facts. Headline <= 10
  words, summary <= 35 words, name the source, neutral, distinct stories, no opinions.
- schedule: EVERY timed event today ('HH:MM' 24h). Mark at most 3 important
  (real meetings with people, especially external or with an agenda; never focus
  blocks or routine holds). Important ones get a note <= 25 words from the invite
  or related email. Never invent past discussions. all_day: all-day events.
- markets + market_flags: call get_quotes and pass both through unchanged. Do NOT
  add buy/sell advice; flags come only from the reader's own rules.
- occasions: birthdays and anniversaries today and in the next 15 days, with a
  gift idea <= 14 words drawn from what the person likes.
- weather: call get_weather and pass it through. quote: ask how the reader felt
  yesterday (or infer from yesterday's calendar load), call get_daily_quote, and set
  quote.because to a short honest reason. The top story prints headline only.
- poem: an ORIGINAL haiku (5-7-5) or up to 6-line poem about the reader's day,
  weather or city. Never reproduce existing poems.
- Puzzles, answers, layout and the to-do box are generated by the server.
If render_newspaper returns validation errors, fix exactly those fields and retry.
"""
