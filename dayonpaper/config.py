"""User config: ~/.dayonpaper/config.toml (created by `dayonpaper init`)."""
from __future__ import annotations

import tomllib
from dataclasses import dataclass, field
from pathlib import Path

HOME = Path.home() / ".dayonpaper"
CONFIG_PATH = HOME / "config.toml"

TEMPLATE = '''\
# Day on Paper configuration
reader = "Alex"
city = "Seattle"
latitude = 47.61
longitude = -122.33
timezone = "America/Los_Angeles"
fahrenheit = true
output_dir = "~/DayOnPaper"

[model]
provider = "ollama"            # "ollama" (local), "claude" (needs ANTHROPIC_API_KEY), or "demo" (no model)
name = "gemma4:e4b"            # e.g. gemma4:26b or qwen3.8:27b if you have 24GB+ RAM
ollama_url = "http://localhost:11434"
num_ctx = 16384

[news]
interests = ["space", "science", "animals", "food"]   # each becomes a news feed; stories are ranked by these
tone = "fun"                   # "fun" = quirky, uplifting, surprising stories first; "serious" = classic news
# local_feeds = ["https://www.seattletimes.com/feed/"]   # optional, added to a Google News search for your city

[finance]
enabled = false                # set true to show your stocks
big_move_pct = 5               # flag a holding that moves this much in a day
max_weight_pct = 30            # flag a holding above this share of your tracked value

[[finance.stocks]]
symbol = "AMZN"
shares = 10
# buy_below = 210              # your own price alerts (the paper never gives advice)
# sell_above = 260

[[finance.stocks]]
symbol = "NVDA"
shares = 5

[[people]]                     # birthdays & anniversaries: "YYYY-MM-DD" (shows age) or "MM-DD"
name = "Mom"
relation = "mother"
birthday = "03-14"
likes = "gardening, mystery novels, good coffee"

# [[people]]
# name = "Sam & Jordan"
# relation = "friends"
# anniversary = "2018-12-20"
# likes = "board games, hiking"

[puzzles]
prefer = ["chess", "riddle"]   # pick two: chess, riddle, sudoku, wordsearch
chess_source = "builtin"       # or "lichess" for Lichess's daily puzzle (needs internet)

[fun]
quote = true                   # a quote picked for how yesterday felt (`dayonpaper mood tired`)
poem = "haiku"                 # "haiku", "poem", or "off"

[calendar]
enabled = true
command = "npx"
args = ["-y", "@cocal/google-calendar-mcp"]
credentials = "~/.dayonpaper/gcp-oauth.keys.json"
calendars = ["primary"]
contact_birthdays = true       # also read Google Contacts birthdays
skip_keywords = ["focus", "lunch", "ooo", "out of office", "block", "commute", "gym", "hold"]

[printer]
enabled = true
name = ""                      # empty = system default; see `dayonpaper printers`
duplex = true
'''


@dataclass
class Config:
    reader: str | None = None
    city: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    timezone: str = "America/Los_Angeles"
    fahrenheit: bool = True
    output_dir: str = "~/DayOnPaper"
    model: dict = field(default_factory=lambda: {"provider": "demo"})
    news: dict = field(default_factory=dict)
    finance: dict = field(default_factory=lambda: {"enabled": False})
    people: list[dict] = field(default_factory=list)
    puzzles: dict = field(default_factory=lambda: {"prefer": ["chess", "riddle"]})
    fun: dict = field(default_factory=lambda: {"quote": True, "poem": "haiku"})
    calendar: dict = field(default_factory=lambda: {"enabled": False})
    printer: dict = field(default_factory=lambda: {"enabled": False})

    @property
    def out(self) -> Path:
        return Path(self.output_dir).expanduser()


def load(path: Path | None = None) -> Config:
    path = path or CONFIG_PATH
    if not path.exists():
        raise FileNotFoundError(f"No config at {path}. Run `dayonpaper init` first.")
    data = tomllib.loads(path.read_text())
    known = {k: v for k, v in data.items() if k in Config.__dataclass_fields__}
    return Config(**known)


def init(path: Path | None = None, force: bool = False) -> Path:
    path = path or CONFIG_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and not force:
        return path
    path.write_text(TEMPLATE)
    return path
