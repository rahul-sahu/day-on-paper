"""Build the bundled chess puzzle bank. Every puzzle is machine-verified:
exactly one first move forces mate (mate in 1, or mate in 2 against every defence).

    python tools/gen_chess.py  ->  dayonpaper/data/chess_puzzles.json
"""
from __future__ import annotations

import json
import random
from pathlib import Path

import chess

OUT = Path(__file__).resolve().parent.parent / "dayonpaper" / "data" / "chess_puzzles.json"

# Hand-written classics; kept only if they verify.
CLASSICS = [
    "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1",                                   # back rank
    "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",     # scholar's mate
    "6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1",                                       # smothered mate
    "3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1",
    "rnbqkbnr/ppppp2p/5p2/6p1/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3",          # fool's mate pattern
    "5rk1/5ppp/8/8/8/8/1Q3PPP/6K1 w - - 0 1",
    "k7/8/1K6/8/8/8/8/7R w - - 0 1",
    "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1",
]

MATERIAL = [  # attacker pieces, defender pieces (kings added automatically)
    ("QR", "PPP"), ("RR", "PP"), ("QB", "PPR"), ("QN", "PPP"), ("RB", "PP"),
    ("RN", "PPP"), ("QRB", "PPPR"), ("RRB", "PPPN"), ("QNB", "PPPB"), ("Q", "PP"),
]


def mates_in_one(b: chess.Board) -> list[chess.Move]:
    out = []
    for m in list(b.legal_moves):
        b.push(m)
        if b.is_checkmate():
            out.append(m)
        b.pop()
    return out


def forces_mate_in_two(b: chess.Board, m: chess.Move) -> bool:
    b.push(m)
    try:
        if b.is_checkmate() or b.is_stalemate() or not any(True for _ in b.legal_moves):
            return False
        for reply in list(b.legal_moves):
            b.push(reply)
            ok = bool(mates_in_one(b))
            b.pop()
            if not ok:
                return False
        return True
    finally:
        b.pop()


def classify(fen: str) -> dict | None:
    b = chess.Board(fen)
    if not b.is_valid() or b.is_game_over():
        return None
    m1 = mates_in_one(b)
    if len(m1) == 1:
        return {"fen": fen, "mate_in": 1, "solution": [b.san(m1[0])]}
    if m1:
        return None
    keys = [m for m in b.legal_moves if forces_mate_in_two(b, m)]
    if len(keys) != 1:
        return None
    key = keys[0]
    b2 = b.copy(); b2.push(key)
    # a representative main line for the answer key
    reply = next(iter(b2.legal_moves))
    b3 = b2.copy(); b3.push(reply)
    finish = mates_in_one(b3)[0]
    line = [b.san(key), b2.san(reply), b3.san(finish)]
    return {"fen": fen, "mate_in": 2, "solution": line, "quiet_key": not b.gives_check(key) and not b.is_capture(key)}


def random_position(rng: random.Random, att: str, dfn: str, white_attacks: bool) -> str | None:
    b = chess.Board(None)
    squares = list(chess.SQUARES)
    rng.shuffle(squares)
    a_col, d_col = (chess.WHITE, chess.BLACK) if white_attacks else (chess.BLACK, chess.WHITE)
    # defender king near an edge, like real mating nets
    edge = [s for s in chess.SQUARES if chess.square_rank(s) in ((7, 6) if white_attacks else (0, 1))]
    dk = rng.choice(edge)
    b.set_piece_at(dk, chess.Piece(chess.KING, d_col))
    free = [s for s in squares if s != dk]
    ak = next(s for s in free if chess.square_distance(s, dk) >= 2)
    b.set_piece_at(ak, chess.Piece(chess.KING, a_col))
    free.remove(ak)
    for sym, col in [(c, a_col) for c in att] + [(c, d_col) for c in dfn]:
        pt = chess.Piece.from_symbol(sym).piece_type
        while free:
            s = free.pop()
            if pt == chess.PAWN and chess.square_rank(s) in (0, 7):
                continue
            if pt == chess.PAWN and col == d_col and chess.square_distance(s, dk) > 2:
                continue  # defender pawns shelter the king
            b.set_piece_at(s, chess.Piece(pt, col))
            break
    b.turn = a_col
    if not b.is_valid() or b.is_check() or b.was_into_check():
        return None
    return b.fen()


def main(target_m2: int = 120, seed: int = 7):
    rng = random.Random(seed)
    bank, seen = [], set()
    for fen in CLASSICS:
        p = classify(fen)
        if p:
            bank.append({**p, "source": "classic"})
            seen.add(fen.split(" ")[0])
    print(f"classics verified: {len(bank)}/{len(CLASSICS)}")
    m1 = m2 = tries = 0
    while m2 < target_m2 and tries < 400000:
        tries += 1
        att, dfn = rng.choice(MATERIAL)
        fen = random_position(rng, att, dfn, white_attacks=rng.random() < 0.7)
        if not fen or fen.split(" ")[0] in seen:
            continue
        p = classify(fen)
        if not p:
            continue
        if p["mate_in"] == 1:
            if m1 >= target_m2 // 2:
                continue
            m1 += 1
        else:
            if not p.get("quiet_key") and rng.random() < 0.6:
                continue  # prefer quiet key moves: they make better puzzles
            m2 += 1
        seen.add(fen.split(" ")[0])
        bank.append({**p, "source": "generated"})
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(bank, indent=0))
    print(f"tries={tries} mate-in-1={sum(p['mate_in']==1 for p in bank)} mate-in-2={sum(p['mate_in']==2 for p in bank)} -> {OUT}")


if __name__ == "__main__":
    main()
