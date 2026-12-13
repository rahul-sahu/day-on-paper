"""Puzzles are generated in code, never by a model: they must be solvable."""
from __future__ import annotations

import json
import random
import string
from pathlib import Path

DATA = Path(__file__).parent / "data"

# ---------------------------------------------------------------- Sudoku

def _sudoku_candidates(grid, r, c):
    used = set(grid[r]) | {grid[i][c] for i in range(9)}
    br, bc = 3 * (r // 3), 3 * (c // 3)
    used |= {grid[i][j] for i in range(br, br + 3) for j in range(bc, bc + 3)}
    return [n for n in range(1, 10) if n not in used]


def _fill(grid, rng):
    for idx in range(81):
        r, c = divmod(idx, 9)
        if grid[r][c] == 0:
            nums = _sudoku_candidates(grid, r, c)
            rng.shuffle(nums)
            for n in nums:
                grid[r][c] = n
                if _fill(grid, rng):
                    return True
            grid[r][c] = 0
            return False
    return True


def _count_solutions(grid, limit=2):
    # most-constrained-cell first keeps this fast
    best, best_cands = None, None
    for r in range(9):
        for c in range(9):
            if grid[r][c] == 0:
                cands = _sudoku_candidates(grid, r, c)
                if not cands:
                    return 0
                if best is None or len(cands) < len(best_cands):
                    best, best_cands = (r, c), cands
    if best is None:
        return 1
    r, c = best
    total = 0
    for n in best_cands:
        grid[r][c] = n
        total += _count_solutions(grid, limit - total)
        if total >= limit:
            break
    grid[r][c] = 0
    return total


CLUES = {"easy": 40, "medium": 32, "hard": 27}


def sudoku(seed: int, difficulty: str = "medium") -> dict:
    """Return {'puzzle': 9x9 with 0 for blanks, 'solution': 9x9}. Unique solution guaranteed."""
    rng = random.Random(seed)
    solution = [[0] * 9 for _ in range(9)]
    _fill(solution, rng)
    puzzle = [row[:] for row in solution]
    target = CLUES.get(difficulty, 32)
    cells = list(range(81))
    rng.shuffle(cells)
    filled = 81
    for idx in cells:
        if filled <= target:
            break
        r, c = divmod(idx, 9)
        keep = puzzle[r][c]
        puzzle[r][c] = 0
        if _count_solutions([row[:] for row in puzzle]) != 1:
            puzzle[r][c] = keep
        else:
            filled -= 1
    return {"puzzle": puzzle, "solution": solution, "difficulty": difficulty}


# ---------------------------------------------------------- Word search

DEFAULT_WORDS = [
    "MORNING", "COFFEE", "HEADLINE", "MARKET", "PUZZLE", "CALENDAR",
    "COLUMN", "EDITION", "PRESS", "READER", "WEATHER", "BRIEF",
]
DIRS = [(0, 1), (1, 0), (1, 1), (-1, 1), (0, -1), (1, -1)]


def _clean(words):
    out = []
    for w in words:
        w = "".join(ch for ch in w.upper() if ch.isalpha())
        if 4 <= len(w) <= 12 and w not in out:
            out.append(w)
    return out


def word_search(seed: int, words: list[str] | None = None, size: int = 13) -> dict:
    rng = random.Random(seed)
    words = _clean(words or []) or DEFAULT_WORDS
    if len(words) < 6:
        words += [w for w in DEFAULT_WORDS if w not in words][: 6 - len(words)]
    words = sorted(words[:12], key=len, reverse=True)
    grid = [[""] * size for _ in range(size)]
    placed, answers = [], {}
    for w in words:
        if len(w) > size:
            continue
        for _ in range(300):
            dr, dc = rng.choice(DIRS)
            r, c = rng.randrange(size), rng.randrange(size)
            er, ec = r + dr * (len(w) - 1), c + dc * (len(w) - 1)
            if not (0 <= er < size and 0 <= ec < size):
                continue
            cells = [(r + dr * i, c + dc * i) for i in range(len(w))]
            if all(grid[a][b] in ("", w[i]) for i, (a, b) in enumerate(cells)):
                for i, (a, b) in enumerate(cells):
                    grid[a][b] = w[i]
                placed.append(w)
                answers[w] = cells
                break
    for r in range(size):
        for c in range(size):
            if not grid[r][c]:
                grid[r][c] = rng.choice(string.ascii_uppercase)
    return {"grid": grid, "words": sorted(placed), "answers": answers}


def daily_seed(d) -> int:
    return int(d.strftime("%Y%m%d"))


# ----------------------------------------------------------------- Chess

def _chess_answer(p: dict) -> str:
    black = " b " in p["fen"]
    sol = p["solution"]
    if p["mate_in"] == 1:
        return ("1... " if black else "1. ") + sol[0]
    if black:
        line = f"1... {sol[0]}! 2. {sol[1]} {sol[2]}"
    else:
        line = f"1. {sol[0]}! {sol[1]} 2. {sol[2]}"
    return line + " (every defence loses)"


def chess_puzzle(d, mate_in: int | None = None) -> dict:
    """Pick today's verified puzzle. Easier early in the week, harder later."""
    import chess
    import chess.svg
    bank = json.loads((DATA / "chess_puzzles.json").read_text())
    if mate_in is None:
        mate_in = 1 if d.weekday() in (0, 6) else 2
    pool = [p for p in bank if p["mate_in"] == mate_in] or bank
    p = pool[d.toordinal() % len(pool)]
    return _chess_payload(p)


def _chess_payload(p: dict) -> dict:
    import chess
    import chess.svg
    board = chess.Board(p["fen"])
    side = "White" if board.turn == chess.WHITE else "Black"
    svg = chess.svg.board(board, orientation=board.turn, size=230, coordinates=True,
                          colors={"square light": "#ffffff", "square dark": "#c8c8c8",
                                  "margin": "#ffffff", "coord": "#555555"})
    return {"svg": svg, "prompt": f"{side} to move and mate in {p['mate_in']}.",
            "answer": _chess_answer(p), "source": p.get("source", ""),
            "fen": board.fen(), "orientation": side.lower()}


def lichess_daily() -> dict | None:
    """Lichess's free daily puzzle (CC0). Returns None on any problem; callers fall back to the bank."""
    try:
        import chess
        import httpx
        r = httpx.get("https://lichess.org/api/puzzle/daily", timeout=8, headers={"Accept": "application/json"})
        r.raise_for_status()
        j = r.json()
        board = chess.Board()
        for san in j["game"]["pgn"].split():
            board.push_san(san)
        moves = [chess.Move.from_uci(u) for u in j["puzzle"]["solution"]]
        if moves[0] not in board.legal_moves:
            return None
        sans, b = [], board.copy()
        for m in moves:
            sans.append(b.san(m))
            b.push(m)
        black = board.turn == chess.BLACK
        svg = chess.svg.board(board, orientation=board.turn, size=230, coordinates=True,
                              colors={"square light": "#ffffff", "square dark": "#c8c8c8", "margin": "#ffffff", "coord": "#555555"})
        side = "Black" if black else "White"
        return {"svg": svg, "prompt": f"{side} to move. Find the best line (Lichess daily, rated {j['puzzle'].get('rating', '?')}).",
                "answer": " ".join(sans), "source": "lichess", "fen": board.fen(), "orientation": side.lower()}
    except Exception:
        return None


# ---------------------------------------------------------------- Riddle

def riddle(d) -> dict:
    bank = json.loads((DATA / "riddles.json").read_text())
    r = bank[(d.toordinal() * 7) % len(bank)]
    return {"prompt": r["q"], "answer": r["a"]}


# ------------------------------------------------------------- Selection

def stored(pz: list[dict]) -> list[dict]:
    """The day's puzzles as plain JSON for the archive: everything but the drawn board.

    A chess board is kept as its position (`fen`) and `orientation`, so it can be drawn again.
    Keeping the puzzles means a year-end book shows the ones that were printed, whatever
    version of Day on Paper makes the book.
    """
    return [{k: v for k, v in p.items() if k != "svg"} for p in pz]


AVAILABLE = ("chess", "riddle", "sudoku", "wordsearch")


def todays_puzzles(d, prefs: list[str] | None = None, words: list[str] | None = None,
                   chess_source: str = "builtin") -> list[dict]:
    """Up to two puzzles, in the reader's order of preference."""
    prefs = [p for p in (prefs or ["chess", "riddle"]) if p in AVAILABLE][:2] or ["chess", "riddle"]
    seed = daily_seed(d)
    out = []
    for kind in prefs:
        if kind == "chess":
            c = (lichess_daily() if chess_source == "lichess" else None) or chess_puzzle(d)
            out.append({"kind": "chess", "title": "Chess", **c})
        elif kind == "riddle":
            out.append({"kind": "riddle", "title": "Riddle", **riddle(d)})
        elif kind == "sudoku":
            difficulty = ["easy", "medium", "medium", "hard", "medium", "hard", "easy"][d.weekday()]
            s = sudoku(seed, difficulty)
            out.append({"kind": "sudoku", "title": "Sudoku", "prompt": f"{difficulty.title()}: fill each row, column and box with 1–9.",
                        "grid": s["puzzle"], "answer_grid": s["solution"], "answer": ""})
        elif kind == "wordsearch":
            w = word_search(seed, words, size=11)
            starts = ", ".join(f"{k} ({c[0][0]+1},{c[0][1]+1})" for k, c in sorted(w["answers"].items()))
            out.append({"kind": "wordsearch", "title": "Word search", "prompt": "Words run in six directions.",
                        "grid": w["grid"], "words": w["words"], "answer": "Row, column of first letter: " + starts})
    return out
