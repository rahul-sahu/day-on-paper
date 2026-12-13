"""User config: ~/.dayonpaper/config.toml (created by `dayonpaper init`)."""
from __future__ import annotations

import json
import re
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
quote_style = "mix"            # funny, motivational, or mix
poem = "haiku"                 # "haiku", "poem", or "off"

[calendar]
enabled = true
command = "npx"
args = ["-y", "@cocal/google-calendar-mcp"]
credentials = "~/.dayonpaper/gcp-oauth.keys.json"
calendars = ["primary"]
contact_birthdays = true       # also read Google Contacts birthdays
skip_keywords = ["focus", "lunch", "ooo", "out of office", "block", "commute", "gym", "hold"]

[delivery]
method = "both"                # "both" = print and show in the chat, "chat" = chat only, "print" = print only
                               # (if printing fails, the paper is shown in the chat, or opened on screen, instead)

[archive]
enabled = true                 # keep every paper in <output_dir>/archive/YEAR/YYYY-MM-DD/ (files on this computer only)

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
    fun: dict = field(default_factory=lambda: {"quote": True, "quote_style": "mix", "poem": "haiku"})
    calendar: dict = field(default_factory=lambda: {"enabled": False})
    printer: dict = field(default_factory=lambda: {"enabled": False})
    delivery: dict = field(default_factory=lambda: {"method": "both"})
    archive: dict = field(default_factory=lambda: {"enabled": True})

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


# ------------------------------------------------- Saving setup answers

QUOTE_STYLES = ("funny", "motivational", "mix")


def _toml_value(v) -> str:
    """A TOML literal for the simple values setup saves. JSON strings are valid TOML basic strings."""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, str):
        return json.dumps(v)
    if isinstance(v, (list, tuple)):
        return "[" + ", ".join(_toml_value(x) for x in v) + "]"
    raise TypeError(f"can't save {type(v).__name__} to config")


def _section_of(line: str) -> str | None:
    m = re.match(r"^\s*\[\[?\s*([A-Za-z0-9_.\-]+)\s*\]\]?\s*(#.*)?$", line)
    return m.group(1) if m else None


def set_values(text: str, changes: dict) -> str:
    """Set keys in a TOML file's text, keeping its comments and everything else.

    `changes` maps "key" (top level) or "section.key" to a value. Only single-line
    values are replaced; the caller checks the result still parses.
    """
    lines = text.splitlines()
    for dotted, value in changes.items():
        section, _, key = dotted.rpartition(".")
        section = section or None
        new = f"{key} = {_toml_value(value)}"
        current, start, end, found = None, 0 if section is None else None, None, False
        for i, line in enumerate(lines):
            s = _section_of(line)
            if s is not None:
                if current == section and start is not None and end is None:
                    end = i
                current = s
                if s == section and start is None:
                    start = i + 1
                continue
            if current == section and re.match(rf"^\s*{re.escape(key)}\s*=", line):
                comment = re.search(r"(\s+#[^\"'\]]*)$", line)  # keep a trailing comment
                lines[i] = new + (comment.group(1) if comment else "")
                found = True
                break
        if found:
            continue
        if section is None:
            first = next((i for i, l in enumerate(lines) if _section_of(l) is not None), len(lines))
            while first > 0 and not lines[first - 1].strip():
                first -= 1
            lines.insert(first, new)
        elif start is None:
            lines += ["", f"[{section}]", new]
        else:
            lines.insert(start, new)
    return "\n".join(lines) + "\n"


def save_settings(changes: dict, path: Path | None = None) -> Path:
    """Set a few dotted keys (e.g. {"delivery.method": "chat"}) in config.toml, keeping everything else."""
    path = path or CONFIG_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    old = path.read_text() if path.exists() else (
        "# Day on Paper settings. This file stays on your computer. Day on Paper has no server.\n")
    if path.exists():
        path.with_name(path.name + ".bak").write_text(old)
    new = set_values(old, changes)
    tomllib.loads(new)  # never write a file that won't load
    path.write_text(new)
    return path


def save_profile(answers: dict, path: Path | None = None) -> Path:
    """Save the setup questionnaire's answers to config.toml.

    Creates a small config if there is none (never the sample template, whose
    example birthdays would print as real ones). An existing config keeps its
    other settings and comments; the old file is kept as config.toml.bak.
    """
    path = path or CONFIG_PATH
    changes = {}
    for k in ("reader", "city", "latitude", "longitude", "timezone", "fahrenheit"):
        if answers.get(k) is not None:
            changes[k] = answers[k]
    if answers.get("interests") is not None:
        changes["news.interests"] = list(answers["interests"])
    if answers.get("puzzles") is not None:
        changes["puzzles.prefer"] = list(answers["puzzles"])
    if answers.get("quote_style") is not None:
        changes["fun.quote_style"] = answers["quote_style"]
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        old = path.read_text()
        path.with_name(path.name + ".bak").write_text(old)
    else:
        old = ("# Day on Paper settings, saved from your setup answers.\n"
               "# This file stays on your computer. Day on Paper has no server.\n")
    new = set_values(old, changes)
    data = tomllib.loads(new)  # never write a file that won't load
    for dotted, value in changes.items():
        node = data
        for part in dotted.split("."):
            node = node.get(part, {}) if isinstance(node, dict) else {}
        if node != value and not (isinstance(value, tuple) and list(value) == node):
            raise ValueError(f"couldn't save {dotted}; edit {path} by hand")
    path.write_text(new)
    return path
