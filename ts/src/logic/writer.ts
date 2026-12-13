// The parts of dayonpaper/writer.py that are plain code: the syllable counter that checks a
// model's haiku, and _cap, which trims text to a number of words. Nothing here calls a model.
import { pyRstripChars, pySplit, pyStripChars } from "./py.js";

/** syllables: a rough English count, good enough to catch a 4-9-6 "haiku". */
export function syllables(line: string): number {
  let total = 0;
  for (const raw of line.toLowerCase().match(/[a-zA-Z']+/g) ?? []) {
    const w = pyStripChars(raw, "'");
    if (!w) continue;
    let n = (w.match(/[aeiouy]+/g) ?? []).length;
    if (w.endsWith("e") && !["le", "ee", "ye"].some((x) => w.endsWith(x)) && n > 1) n -= 1;
    if ((w.endsWith("es") || w.endsWith("ed")) && n > 1 && !["ted", "ded", "ses", "zes", "ches", "shes"].some((x) => w.endsWith(x))) n -= 1;
    total += Math.max(n, 1);
  }
  return total;
}

/** is_haiku: three lines of 5, 7 and 5 syllables, give or take one each. */
export function isHaiku(lines: readonly string[]): boolean {
  if (lines.length !== 3) return false;
  return lines.every((l, i) => Math.abs(syllables(l) - [5, 7, 5][i]!) <= 1);
}

/** _cap: the first n words and "…" when the text is longer; the text as it was otherwise. */
export function cap(text: string | null, n: number): string | null {
  const w = pySplit(text || "");
  if (w.length <= n) return text;
  return pyRstripChars(w.slice(0, n).join(" "), ",;:") + "…";
}
