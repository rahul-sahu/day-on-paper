// Puzzles are made in code, never by a model, so they can be solved: ported from
// dayonpaper/puzzles.py (the edition-format-2 version, which keeps a chess board as its FEN).
//
// The rules are Python's: the same clue counts, word rules, directions and grid sizes, and the same
// picks from the same bundled riddles and chess positions. The random numbers are not: Python's
// Mersenne Twister isn't copied, so a date gives the same sudoku and word search every time in
// TypeScript, but not the ones Python makes for it. test/puzzles.test.ts checks the rules on 400
// dates; test/logic.parity.test.ts checks the picks against Python.
import CHESS_BANK from "../../../dayonpaper/data/chess_puzzles.json" with { type: "json" };
import RIDDLES from "../../../dayonpaper/data/riddles.json" with { type: "json" };
import { toordinal, weekday } from "../render/py.js";
import { boardSvg, parseFen, type Color } from "./chess.js";
import { pyCompare, pyIsAlpha, pyLen } from "./py.js";

// ---- random numbers -----------------------------------------------------------------------------

/**
 * A small seeded generator (sfc32, seeded through splitmix32): the same seed gives the same
 * numbers on every machine and Node version, which Math.random() does not.
 */
export class Rng {
  private a: number; private b: number; private c: number; private d: number;
  constructor(seed: number) {
    let s = seed >>> 0;
    const split = () => {
      s = (s + 0x9e3779b9) >>> 0;
      let z = s;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
      return (z ^ (z >>> 16)) >>> 0;
    };
    this.a = split(); this.b = split(); this.c = split(); this.d = 1;
    for (let i = 0; i < 12; i++) this.u32();
  }
  /** The next 32 random bits. */
  u32(): number {
    const t = (((this.a + this.b) >>> 0) + this.d) >>> 0;
    this.d = (this.d + 1) >>> 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) >>> 0;
    this.c = ((this.c << 21) | (this.c >>> 11)) >>> 0;
    this.c = (this.c + t) >>> 0;
    return t;
  }
  /** A whole number from 0 to n - 1, without bias (n up to 2**32). */
  below(n: number): number {
    const limit = 2 ** 32 - (2 ** 32 % n);
    for (;;) {
      const x = this.u32();
      if (x < limit) return x % n;
    }
  }
  choice<T>(xs: readonly T[]): T { return xs[this.below(xs.length)]!; }
  /** Shuffle in place (Fisher-Yates, as random.shuffle). */
  shuffle<T>(xs: T[]): T[] {
    for (let i = xs.length - 1; i > 0; i--) {
      const j = this.below(i + 1);
      [xs[i], xs[j]] = [xs[j]!, xs[i]!];
    }
    return xs;
  }
}

// ---- sudoku --------------------------------------------------------------------------------------

export type Grid = number[][];

function candidates(grid: Grid, r: number, c: number): number[] {
  const used = new Set<number>(grid[r]);
  for (let i = 0; i < 9; i++) used.add(grid[i]![c]!);
  const br = 3 * Math.floor(r / 3), bc = 3 * Math.floor(c / 3);
  for (let i = br; i < br + 3; i++) for (let j = bc; j < bc + 3; j++) used.add(grid[i]![j]!);
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => !used.has(n));
}

function fill(grid: Grid, rng: Rng): boolean {
  for (let idx = 0; idx < 81; idx++) {
    const r = Math.floor(idx / 9), c = idx % 9;
    if (grid[r]![c] === 0) {
      for (const n of rng.shuffle(candidates(grid, r, c))) {
        grid[r]![c] = n;
        if (fill(grid, rng)) return true;
      }
      grid[r]![c] = 0;
      return false;
    }
  }
  return true;
}

/** How many ways the grid can be finished, counting no further than `limit`. */
export function countSolutions(grid: Grid, limit = 2): number {
  // most constrained cell first keeps this fast
  let best: [number, number] | null = null;
  let bestCands: number[] = [];
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      if (grid[r]![c] === 0) {
        const cands = candidates(grid, r, c);
        if (cands.length === 0) return 0;
        if (best === null || cands.length < bestCands.length) { best = [r, c]; bestCands = cands; }
      }
    }
  }
  if (best === null) return 1;
  const [r, c] = best;
  let total = 0;
  for (const n of bestCands) {
    grid[r]![c] = n;
    total += countSolutions(grid, limit - total);
    if (total >= limit) break;
  }
  grid[r]![c] = 0;
  return total;
}

export const CLUES: Record<string, number> = { easy: 40, medium: 32, hard: 27 };

export interface Sudoku { puzzle: Grid; solution: Grid; difficulty: string }

/**
 * sudoku: a full grid, then clues taken away in random order, each only if the puzzle still has
 * one solution, until the clue count for the difficulty is reached (32 for an unknown one). As
 * in Python this is one pass over the cells: when no further clue can go, the puzzle keeps a few
 * more than the target (it happens for "hard" about once in 200).
 */
export function sudoku(seed: number, difficulty = "medium"): Sudoku {
  const rng = new Rng(seed);
  const solution: Grid = Array.from({ length: 9 }, () => Array<number>(9).fill(0));
  fill(solution, rng);
  const puzzle = solution.map((row) => [...row]);
  const target = CLUES[difficulty] ?? 32;
  const cells = rng.shuffle(Array.from({ length: 81 }, (_, i) => i));
  let filled = 81;
  for (const idx of cells) {
    if (filled <= target) break;
    const r = Math.floor(idx / 9), c = idx % 9;
    const keep = puzzle[r]![c]!;
    puzzle[r]![c] = 0;
    if (countSolutions(puzzle.map((row) => [...row])) !== 1) puzzle[r]![c] = keep;
    else filled -= 1;
  }
  return { puzzle, solution, difficulty };
}

// ---- word search ---------------------------------------------------------------------------------

export const DEFAULT_WORDS = ["MORNING", "COFFEE", "HEADLINE", "MARKET", "PUZZLE", "CALENDAR",
  "COLUMN", "EDITION", "PRESS", "READER", "WEATHER", "BRIEF"] as const;
/** The six ways a word runs: right, down, down-right, up-right, left, down-left. */
export const DIRS: readonly (readonly [number, number])[] = [[0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [1, -1]];
const ASCII_UPPERCASE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** _clean: upper case, letters only (of any script), 4 to 12 letters, no repeats, in order. */
export function clean(words: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of words) {
    const w = Array.from(raw.toUpperCase()).filter(pyIsAlpha).join("");
    const n = pyLen(w);
    if (n >= 4 && n <= 12 && !out.includes(w)) out.push(w);
  }
  return out;
}

/**
 * The words word_search tries to place, longest first: the reader's cleaned words (or the
 * defaults when none survive), topped up to 6 from the defaults, at most 12 (the first 12, before
 * sorting). A word longer than the grid is then skipped, so a 12-letter word never goes in the
 * 11 by 11 grid the paper prints.
 */
export function wordList(words: readonly string[] | null | undefined): string[] {
  let list = clean(words ?? []);
  if (list.length === 0) list = [...DEFAULT_WORDS];
  if (list.length < 6) list.push(...DEFAULT_WORDS.filter((w) => !list.includes(w)).slice(0, 6 - list.length));
  return list.slice(0, 12).sort((a, b) => pyLen(b) - pyLen(a)); // stable, as sorted(key=len, reverse=True)
}

export interface WordSearch {
  /** size rows of size letters, upper case. */
  grid: string[][];
  /** The words placed, sorted. */
  words: string[];
  /** Each placed word's cells, first letter first, as [row, column] from 0. */
  answers: Record<string, [number, number][]>;
}

/**
 * word_search: each word gets 300 tries at a random start and direction; it goes in where every
 * cell is empty or already holds the same letter, and is left out if no try fits. The empty
 * cells are then filled with random letters A to Z.
 */
export function wordSearch(seed: number, words?: readonly string[] | null, size = 13): WordSearch {
  const rng = new Rng(seed);
  const list = wordList(words);
  const grid: string[][] = Array.from({ length: size }, () => Array<string>(size).fill(""));
  const placed: string[] = [];
  const answers: Record<string, [number, number][]> = {};
  for (const w of list) {
    const letters = Array.from(w);
    if (letters.length > size) continue;
    for (let t = 0; t < 300; t++) {
      const [dr, dc] = rng.choice(DIRS);
      const r = rng.below(size), c = rng.below(size);
      const er = r + dr * (letters.length - 1), ec = c + dc * (letters.length - 1);
      if (!(er >= 0 && er < size && ec >= 0 && ec < size)) continue;
      const cells = letters.map((_, i) => [r + dr * i, c + dc * i] as [number, number]);
      if (cells.every(([a, b], i) => grid[a]![b] === "" || grid[a]![b] === letters[i])) {
        cells.forEach(([a, b], i) => { grid[a]![b] = letters[i]!; });
        placed.push(w);
        answers[w] = cells;
        break;
      }
    }
  }
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!grid[r]![c]) grid[r]![c] = rng.choice(Array.from(ASCII_UPPERCASE));
  return { grid, words: [...placed].sort(pyCompare), answers };
}

/** daily_seed: the date as the number YYYYMMDD. */
export const dailySeed = (d: string) => Number(d.replace(/-/g, ""));

// ---- chess ---------------------------------------------------------------------------------------

/** A position from dayonpaper/data/chess_puzzles.json. */
export interface BankPuzzle { fen: string; mate_in: number; solution: string[]; source?: string; quiet_key?: boolean }
export const CHESS: readonly BankPuzzle[] = CHESS_BANK;

/** _chess_answer: the solution as the paper prints it, "1. Qh5! g6 2. Qxf7# (every defence loses)". */
export function chessAnswer(p: BankPuzzle): string {
  const black = p.fen.includes(" b ");
  const sol = p.solution;
  if (p.mate_in === 1) return (black ? "1... " : "1. ") + sol[0];
  const line = black ? `1... ${sol[0]}! 2. ${sol[1]} ${sol[2]}` : `1. ${sol[0]}! ${sol[1]} 2. ${sol[2]}`;
  return `${line} (every defence loses)`;
}

export interface ChessPayload {
  /** The board, drawn with the side to move at the bottom; trusted markup for the template. */
  svg: string;
  prompt: string;
  answer: string;
  source: string;
  /** The position, so the board can be drawn again from the archive. */
  fen: string;
  orientation: Color;
}

/** _chess_payload: a bank position, checked and drawn. */
export function chessPayload(p: BankPuzzle): ChessPayload {
  const pos = parseFen(p.fen);
  const side = pos.turn === "white" ? "White" : "Black";
  return { svg: boardSvg(pos, { size: 230 }), prompt: `${side} to move and mate in ${p.mate_in}.`, answer: chessAnswer(p),
    source: p.source ?? "", fen: pos.fen, orientation: pos.turn };
}

/** chess_puzzle: today's position, mate in 1 on Sunday and Monday and mate in 2 the rest of the week. */
export function chessPuzzle(d: string, mateIn?: number | null): ChessPayload {
  const n = mateIn ?? (weekday(d) === 0 || weekday(d) === 6 ? 1 : 2);
  const matching = CHESS.filter((p) => p.mate_in === n);
  const pool = matching.length ? matching : CHESS;
  return chessPayload(pool[toordinal(d) % pool.length]!);
}

// ---- riddle --------------------------------------------------------------------------------------

/** riddle: today's riddle from the bundled bank. */
export function riddle(d: string): { prompt: string; answer: string } {
  const r = RIDDLES[(toordinal(d) * 7) % RIDDLES.length]!;
  return { prompt: r.q, answer: r.a };
}

// ---- the day's puzzles ---------------------------------------------------------------------------

export const AVAILABLE = ["chess", "riddle", "sudoku", "wordsearch"] as const;
export type Kind = (typeof AVAILABLE)[number];

export type ChessPuzzle = { kind: "chess"; title: string } & ChessPayload;
export type RiddlePuzzle = { kind: "riddle"; title: string; prompt: string; answer: string };
export type SudokuPuzzle = { kind: "sudoku"; title: string; prompt: string; grid: Grid; answer_grid: Grid; answer: string };
export type WordSearchPuzzle = { kind: "wordsearch"; title: string; prompt: string; grid: string[][]; words: string[]; answer: string };
/** A puzzle as todays_puzzles() returns it, which the template prints (src/render/template.ts). */
export type DailyPuzzle = ChessPuzzle | RiddlePuzzle | SudokuPuzzle | WordSearchPuzzle;

const DIFFICULTY = ["easy", "medium", "medium", "hard", "medium", "hard", "easy"]; // Monday first

/**
 * todays_puzzles: up to two puzzles, in the reader's order of preference (chess and riddle when
 * none are known). As in Python the same kind can be asked for twice, and comes twice.
 *
 * `chessSource` "lichess" means Lichess's daily puzzle in Python; that needs the network and a
 * move generator, so for now it falls back to the bundled positions, as Python does when Lichess
 * can't be reached.
 */
export function todaysPuzzles(d: string, prefs?: readonly string[] | null, words?: readonly string[] | null,
  chessSource = "builtin"): DailyPuzzle[] {
  void chessSource;
  const asked = (prefs && prefs.length ? prefs : ["chess", "riddle"]).filter((p): p is Kind => (AVAILABLE as readonly string[]).includes(p)).slice(0, 2);
  const kinds: Kind[] = asked.length ? asked : ["chess", "riddle"];
  const seed = dailySeed(d);
  const out: DailyPuzzle[] = [];
  for (const kind of kinds) {
    if (kind === "chess") {
      out.push({ kind: "chess", title: "Chess", ...chessPuzzle(d) });
    } else if (kind === "riddle") {
      out.push({ kind: "riddle", title: "Riddle", ...riddle(d) });
    } else if (kind === "sudoku") {
      const difficulty = DIFFICULTY[weekday(d)]!;
      const s = sudoku(seed, difficulty);
      const title = difficulty[0]!.toUpperCase() + difficulty.slice(1);
      out.push({ kind: "sudoku", title: "Sudoku", prompt: `${title}: fill each row, column and box with 1–9.`,
        grid: s.puzzle, answer_grid: s.solution, answer: "" });
    } else {
      const w = wordSearch(seed, words, 11);
      const starts = Object.keys(w.answers).sort(pyCompare).map((k) => `${k} (${w.answers[k]![0]![0] + 1},${w.answers[k]![0]![1] + 1})`).join(", ");
      out.push({ kind: "wordsearch", title: "Word search", prompt: "Words run in six directions.",
        grid: w.grid, words: w.words, answer: "Row, column of first letter: " + starts });
    }
  }
  return out;
}

/** stored: the day's puzzles as plain JSON for the archive, everything but the drawn board. */
export function stored(pz: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  return pz.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== "svg")));
}
