// A chess position from its FEN, checked by a small parser of our own, and drawn as a plain,
// print-friendly SVG board (python-chess draws it in the Python version; nothing here comes from it).
// The pieces are simple shapes drawn for this file.

export type Color = "white" | "black";
/** A piece as FEN writes it: KQRBNP for White, kqrbnp for Black. */
export type PieceChar = "K" | "Q" | "R" | "B" | "N" | "P" | "k" | "q" | "r" | "b" | "n" | "p";

export interface Position {
  /** 64 squares, a8 first and h1 last, as the FEN lists them; null for an empty square. */
  squares: (PieceChar | null)[];
  turn: Color;
  castling: string;
  enPassant: string;
  halfmove: number;
  fullmove: number;
  /** The FEN written out in full, as python-chess's board.fen() does for a position like this. */
  fen: string;
}

export class FenError extends Error {
  constructor(fen: string, why: string) {
    super(`bad FEN ${JSON.stringify(fen)}: ${why}`);
    this.name = "FenError";
  }
}

const FILES = "abcdefgh";
const sq = (file: number, rank: number) => (7 - rank) * 8 + file; // rank 0 is rank 1
const at = (p: (PieceChar | null)[], file: number, rank: number) =>
  file >= 0 && file < 8 && rank >= 0 && rank < 8 ? p[sq(file, rank)] ?? null : null;
const white = (c: PieceChar) => c === c.toUpperCase();

/** Is the square of `color`'s king attacked by the other side? */
function inCheck(p: (PieceChar | null)[], color: Color): boolean {
  const king = color === "white" ? "K" : "k";
  const i = p.indexOf(king);
  if (i < 0) return false;
  const kf = i % 8, kr = 7 - Math.floor(i / 8);
  const enemy = (c: PieceChar | null, ...kinds: string[]) => c !== null && white(c) !== (color === "white") && kinds.includes(c.toLowerCase());
  // pawns attack diagonally forward, so look back toward them
  const dir = color === "white" ? 1 : -1;
  if (enemy(at(p, kf - 1, kr + dir), "p") || enemy(at(p, kf + 1, kr + dir), "p")) return true;
  for (const [df, dr] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]] as const) {
    if (enemy(at(p, kf + df, kr + dr), "n")) return true;
  }
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
    if ((df || dr) && enemy(at(p, kf + df, kr + dr), "k")) return true;
  }
  const rays: [number, number, string][] = [
    [1, 0, "r"], [-1, 0, "r"], [0, 1, "r"], [0, -1, "r"], [1, 1, "b"], [1, -1, "b"], [-1, 1, "b"], [-1, -1, "b"],
  ];
  for (const [df, dr, kind] of rays) {
    for (let f = kf + df, r = kr + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) {
      const c = at(p, f, r);
      if (c === null) continue;
      if (enemy(c, kind, "q")) return true;
      break;
    }
  }
  return false;
}

/**
 * Read a FEN: the placement and side to move, then castling, en passant, the halfmove clock and the
 * move number (defaults "-", "-", 0 and 1 when left off). Throws FenError for anything python-chess
 * would refuse to set up or call invalid: a rank that isn't 8 squares, a king missing or doubled,
 * a pawn on the first or last rank, castling without its king and rook at home, an en passant
 * square that no pawn just passed, or the side that just moved left in check.
 */
export function parseFen(fen: string): Position {
  const bad = (why: string) => new FenError(fen, why);
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 2 || parts.length > 6) throw bad("expected 2 to 6 fields");
  const [placement, side, castling = "-", ep = "-", half = "0", full = "1"] = parts as [string, string, ...string[]];
  const ranks = placement.split("/");
  if (ranks.length !== 8) throw bad("expected 8 ranks");
  const squares: (PieceChar | null)[] = [];
  for (const rank of ranks) {
    let n = 0;
    let lastDigit = false;
    for (const ch of rank) {
      if (/^[1-8]$/.test(ch)) {
        if (lastDigit) throw bad("two digits in a row");
        n += +ch;
        for (let k = 0; k < +ch; k++) squares.push(null);
        lastDigit = true;
      } else if (/^[KQRBNPkqrbnp]$/.test(ch)) {
        n += 1;
        squares.push(ch as PieceChar);
        lastDigit = false;
      } else throw bad(`unexpected ${JSON.stringify(ch)}`);
    }
    if (n !== 8) throw bad(`a rank of ${n} squares`);
  }
  if (side !== "w" && side !== "b") throw bad("side to move must be w or b");
  const turn: Color = side === "w" ? "white" : "black";
  for (const k of ["K", "k"] as const) {
    if (squares.filter((c) => c === k).length !== 1) throw bad(`expected one ${k === "K" ? "white" : "black"} king`);
  }
  for (let f = 0; f < 8; f++) {
    if ([at(squares, f, 0), at(squares, f, 7)].some((c) => c === "P" || c === "p")) throw bad("a pawn on the first or last rank");
  }
  if (castling !== "-") {
    if (!/^K?Q?k?q?$/.test(castling) || castling === "") throw bad("castling must be - or some of KQkq in that order");
    const need: Record<string, [string, number, number][]> = {
      K: [["K", 4, 0], ["R", 7, 0]], Q: [["K", 4, 0], ["R", 0, 0]], k: [["k", 4, 7], ["r", 7, 7]], q: [["k", 4, 7], ["r", 0, 7]],
    };
    for (const c of castling) {
      if (!need[c]!.every(([piece, f, r]) => at(squares, f, r) === piece)) throw bad(`castling ${c} without its king and rook at home`);
    }
  }
  if (ep !== "-") {
    const m = /^([a-h])([36])$/.exec(ep);
    if (!m) throw bad("en passant must be - or a square on rank 3 or 6");
    const f = FILES.indexOf(m[1]!), r = +m[2]! - 1;
    // the pawn that just moved two squares stands in front of the square, which is empty, as is the one it came from
    const ok = turn === "white"
      ? r === 5 && at(squares, f, 4) === "p" && at(squares, f, 5) === null && at(squares, f, 6) === null
      : r === 2 && at(squares, f, 3) === "P" && at(squares, f, 2) === null && at(squares, f, 1) === null;
    if (!ok) throw bad("no pawn just passed the en passant square");
  }
  if (!/^\d+$/.test(half) || !/^\d+$/.test(full) || +full < 1) throw bad("bad move counters");
  if (inCheck(squares, turn === "white" ? "black" : "white")) throw bad("the side not to move is in check");
  return { squares, turn, castling, enPassant: ep, halfmove: +half, fullmove: +full, fen: [placement, side, castling, ep, String(+half), String(+full)].join(" ") };
}

/** Is the side to move in check? */
export const sideToMoveInCheck = (p: Position) => inCheck(p.squares, p.turn);

// ---- drawing ------------------------------------------------------------------------------------

// Piece shapes on a 45 by 45 square: outline paths and detail lines.
const SHAPES: Record<string, { body: string; detail?: string }> = {
  p: { body: "M22.5 9a5 5 0 0 0-3 9c-2.2 1.3-3.5 3.4-3.5 5.5 0 1.6.8 3 2 4-3 1.4-6 4.6-6 9.5h21c0-4.9-3-8.1-6-9.5 1.2-1 2-2.4 2-4 0-2.1-1.3-4.2-3.5-5.5a5 5 0 0 0-3-9z" },
  r: { body: "M11 37h23v-3H11zM14 34l1.5-4h14l1.5 4zM15.5 30V17h14v13zM13 17l2.5-3h14l2.5 3zM12 14V9h4v2h4V9h5v2h4V9h4v5z", detail: "M15.5 17h14M15.5 30h14" },
  n: { body: "M13 37h21v-6c0-9-3-16-11-19l-1-4-3 4c-3 2-6 6-7 9-1 2 1 4 3 3l4-2c1 2 0 4-3 6-2 2-3 5-3 9z", detail: "M17.5 17.5h.1M21 12.5c2 1 3 3 3 5" },
  b: { body: "M10 37h25v-3H10zM15 34c0-3 3-4 3-4-4-2-5-6-3-10 2-4 7.5-8 7.5-8s5.5 4 7.5 8c2 4 1 8-3 10 0 0 3 1 3 4zM22.5 12a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z", detail: "M24.5 17l-4 6M17 30h11" },
  q: { body: "M10 37h25v-3H10zM12 34l-2.5-17 6.5 9 2-12 4.5 11 4.5-11 2 12 6.5-9-2.5 17zM9.5 17a2 2 0 1 1 0-.1zM16 13.5a2 2 0 1 1 0-.1zM22.5 12a2 2 0 1 1 0-.1zM29 13.5a2 2 0 1 1 0-.1zM35.5 17a2 2 0 1 1 0-.1z", detail: "M12.5 30h20" },
  k: { body: "M10 37h25v-3H10zM12 34c-3-5-2-11 3-12 3-1 6 1 7.5 4 1.5-3 4.5-5 7.5-4 5 1 6 7 3 12zM21 22v-7h-3v-3h3V8h3v4h3v3h-3v7z", detail: "M12.5 30h20M22.5 26v6" },
};

/** Draw a board the way the paper prints it: the side to move at the bottom, files and ranks marked. */
export function boardSvg(pos: Position, opts: { size?: number; orientation?: Color } = {}): string {
  const size = opts.size ?? 230;
  const flip = (opts.orientation ?? pos.turn) === "black";
  const m = 15, s = 25; // margin and square, in a 230 by 230 box
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 230 230" width="${size}" height="${size}" role="img" aria-label="Chess position, ${pos.turn} to move">`);
  parts.push(`<desc>${pos.fen}</desc>`);
  const used = new Set(pos.squares.filter((c) => c !== null).map((c) => `${white(c) ? "w" : "b"}${c.toLowerCase()}`));
  const defs = Object.entries(SHAPES).flatMap(([k, { body, detail }]) => [
    `<g id="dop-w${k}"><path d="${body}" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/>${detail ? `<path d="${detail}" fill="none" stroke="#111" stroke-width="1.5" stroke-linecap="round"/>` : ""}</g>`,
    `<g id="dop-b${k}"><path d="${body}" fill="#111" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/>${detail ? `<path d="${detail}" fill="none" stroke="#fff" stroke-width="1.2" stroke-linecap="round"/>` : ""}</g>`,
  ].filter((g) => used.has(g.slice(11, 13))));
  parts.push(`<defs>${defs.join("")}</defs>`);
  parts.push(`<rect x="0" y="0" width="230" height="230" fill="#fff"/>`);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const file = flip ? 7 - col : col, rank = flip ? row : 7 - row;
      const x = m + col * s, y = m + row * s;
      const dark = (file + rank) % 2 === 0;
      parts.push(`<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${dark ? "#c8c8c8" : "#ffffff"}" class="square ${dark ? "dark" : "light"} ${FILES[file]}${rank + 1}"/>`);
      const piece = at(pos.squares, file, rank);
      if (piece) {
        const id = `dop-${white(piece) ? "w" : "b"}${piece.toLowerCase()}`;
        parts.push(`<use href="#${id}" transform="translate(${x} ${y}) scale(${(s / 45).toFixed(4)})" class="piece ${piece}"/>`);
      }
    }
  }
  parts.push(`<rect x="${m}" y="${m}" width="${8 * s}" height="${8 * s}" fill="none" stroke="#111" stroke-width="1"/>`);
  for (let i = 0; i < 8; i++) {
    const file = FILES[flip ? 7 - i : i]!, rank = flip ? i + 1 : 8 - i;
    parts.push(`<text x="${m + i * s + s / 2}" y="${m + 8 * s + 11}" font-size="10" text-anchor="middle" font-family="sans-serif" fill="#555555">${file}</text>`);
    parts.push(`<text x="${m / 2}" y="${m + i * s + s / 2 + 3.5}" font-size="10" text-anchor="middle" font-family="sans-serif" fill="#555555">${rank}</text>`);
  }
  // who moves: a small disc beside the bottom right corner, white or black
  parts.push(`<circle cx="${m + 8 * s + m / 2}" cy="${m + 8 * s + m / 2}" r="4.5" fill="${pos.turn === "white" ? "#fff" : "#111"}" stroke="#111" stroke-width="1.2"><title>${pos.turn === "white" ? "White" : "Black"} to move</title></circle>`);
  parts.push("</svg>");
  return parts.join("");
}
