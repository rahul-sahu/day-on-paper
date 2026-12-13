"""Python side of the logic comparison: reads a JSON list of {"fn": "module.name", "args": [...]}
on stdin and prints, for each, {"ok": result} or {"error": "<exception type>"}.

Dates go in and come out as "YYYY-MM-DD" text; floats that JSON can't hold (inf, nan) come out
as {"nonfinite": "inf"} and the like, and -0.0 as {"negzero": true}, so both sides compare them.

Run from the repo root so `dayonpaper` imports (or with PYTHONPATH pointing at another copy).
Only the standard library and pydantic are needed: quotes.py and writer.py (through llm.py)
import httpx at the top and puzzles.py imports python-chess inside its chess functions, so both
are replaced below by small stand-ins with only the names those modules use. Nothing here makes
a network call. The chess stand-in reads the side to move from the FEN and gives the FEN back
unchanged as board.fen(), which is what python-chess gives for every position in the bundled
bank (none has an en passant square, and all castling rights match the kings and rooks).
"""
import json
import math
import os
import sys
import tempfile
import types
from datetime import date

# ---- stand-ins for the libraries this machine may not have ------------------------------------

httpx = types.ModuleType("httpx")  # imported, never called by the functions compared here
sys.modules["httpx"] = httpx

chess = types.ModuleType("chess")
chess.WHITE, chess.BLACK = True, False


class _Board:
    def __init__(self, fen=None):
        self._fen = fen
        self.turn = fen.split()[1] == "w"

    def fen(self):
        return self._fen


chess.Board = _Board
chess_svg = types.ModuleType("chess.svg")
chess_svg.board = lambda board, **kw: "<svg/>"
chess.svg = chess_svg
sys.modules["chess"], sys.modules["chess.svg"] = chess, chess_svg

from dayonpaper import finance, mood, occasions, puzzles, quotes, writer  # noqa: E402

# ---- calls --------------------------------------------------------------------------------------

D = date.fromisoformat


def _with_log(content, f):
    """Call f(path) with a mood log holding `content` (JSON text), or no log at all for None."""
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "sub", "mood.json")
        if content is not None:
            os.makedirs(os.path.dirname(path))
            with open(path, "w") as fh:
                fh.write(content)
        from pathlib import Path
        out = f(Path(path))
        written = open(path).read() if os.path.exists(path) else None
        return out, written


def log_mood(m, day, content):
    out, written = _with_log(content, lambda p: mood.log_mood(m, D(day), p))
    return {"mood": out, "file": written}


def chess_puzzle(day, mate_in=None):
    p = puzzles.chess_puzzle(D(day), mate_in)
    p.pop("svg")
    return p


def todays_puzzles(day, prefs, words, source):
    out = []
    for p in puzzles.todays_puzzles(D(day), prefs, words, source):
        p = dict(p)
        # the generated grids differ by design (different random numbers); compare the rest
        for k in ("svg", "grid", "answer_grid", "words"):
            p.pop(k, None)
        if p["kind"] == "wordsearch":
            p["answer"] = p["answer"].split(":")[0]
        out.append(p)
    return out


def word_candidates(words):
    # On a 40 by 40 grid every word of 4 to 12 letters finds a place, so this is the list word_search
    # tries to place, sorted.
    return puzzles.word_search(1, words, size=40)["words"]


CALLS = {
    "occasions._parse": lambda s: list(occasions._parse(s)),
    "occasions._next": lambda m, d, today: occasions._next(m, d, D(today)),
    "occasions._ordinal": occasions._ordinal,
    "occasions.from_people": lambda people, today, *h: occasions.from_people(people, D(today), *h),
    "occasions.from_calendar": lambda events, today, *h: occasions.from_calendar(events, D(today), *h),
    "occasions.merge": occasions.merge,
    "finance.evaluate": finance.evaluate,
    "mood.meeting_hours": mood.meeting_hours,
    "mood.yesterday": lambda day, events, content: _with_log(content, lambda p: mood.yesterday(D(day), events, p))[0],
    "mood.logged": lambda day, content: _with_log(content, lambda p: mood.logged(D(day), p))[0],
    "mood.log_mood": log_mood,
    "mood.quote_for": lambda m, day, *style: mood.quote_for(m, D(day), *style),
    "quotes.parse_yahoo": quotes.parse_yahoo,
    "writer.syllables": writer.syllables,
    "writer.is_haiku": writer.is_haiku,
    "writer._cap": writer._cap,
    "puzzles.daily_seed": lambda day: puzzles.daily_seed(D(day)),
    "puzzles.riddle": lambda day: puzzles.riddle(D(day)),
    "puzzles.chess_puzzle": chess_puzzle,
    "puzzles._chess_answer": puzzles._chess_answer,
    "puzzles._clean": puzzles._clean,
    "puzzles.word_candidates": word_candidates,
    "puzzles.todays_puzzles": todays_puzzles,
    "puzzles.stored": lambda pz: puzzles.stored(pz) if hasattr(puzzles, "stored") else {"missing": True},
    "puzzles.has_format_2": lambda: hasattr(puzzles, "stored"),
}


def plain(v):
    if isinstance(v, float):
        if not math.isfinite(v):
            return {"nonfinite": repr(v)}
        if v == 0 and math.copysign(1, v) < 0:
            return {"negzero": True}
        return v
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, dict):
        return {str(k): plain(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [plain(x) for x in v]
    return v


def unplain(v):
    """The inputs use the same spelling for floats JSON can't hold."""
    if isinstance(v, dict):
        if set(v) == {"nonfinite"}:
            return float(v["nonfinite"])
        if set(v) == {"negzero"}:
            return -0.0
        return {k: unplain(x) for k, x in v.items()}
    if isinstance(v, list):
        return [unplain(x) for x in v]
    return v


def run(case):
    try:
        return {"ok": plain(CALLS[case["fn"]](*unplain(case["args"])))}
    except Exception as err:
        return {"error": type(err).__name__}


print(json.dumps([run(c) for c in json.load(sys.stdin)], ensure_ascii=False, allow_nan=False))
