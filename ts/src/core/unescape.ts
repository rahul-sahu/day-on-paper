// html.unescape: named and numeric character references, by the HTML 5 rules Python follows,
// including its fix-ups for invalid numbers and its longest-match for names written without ";".
// The table is Python's html.entities.html5 (test/core.parity.test.ts checks it is the same).
import HTML5 from "./html5-entities.json" with { type: "json" };

const NAMES = HTML5 as Record<string, string>;
const has = (k: string) => Object.prototype.hasOwnProperty.call(NAMES, k);

const INVALID_CHARREFS: Record<number, string> = {
  0x00: "�", 0x0d: "\r", 0x80: "€", 0x81: "\x81", 0x82: "‚", 0x83: "ƒ", 0x84: "„",
  0x85: "…", 0x86: "†", 0x87: "‡", 0x88: "ˆ", 0x89: "‰", 0x8a: "Š", 0x8b: "‹",
  0x8c: "Œ", 0x8d: "\x8d", 0x8e: "Ž", 0x8f: "\x8f", 0x90: "\x90", 0x91: "‘", 0x92: "’",
  0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0x98: "˜", 0x99: "™",
  0x9a: "š", 0x9b: "›", 0x9c: "œ", 0x9d: "\x9d", 0x9e: "ž", 0x9f: "Ÿ",
};

function invalidCodepoint(n: number): boolean {
  if ((n >= 0x1 && n <= 0x8) || n === 0xb || (n >= 0xe && n <= 0x1f) || (n >= 0x7f && n <= 0x9f)) return true;
  if (n >= 0xfdd0 && n <= 0xfdef) return true;
  return (n & 0xfffe) === 0xfffe && n <= 0x10ffff; // xFFFE and xFFFF in every plane
}

const CHARREF = /&(#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[^\t\n\f <&#;]{1,32};?)/gu;

function replace(_: string, s: string): string {
  if (s[0] === "#") {
    const digits = s[1] === "x" || s[1] === "X" ? s.slice(2).replace(/;$/, "") : s.slice(1).replace(/;$/, "");
    // past U+10FFFF only the size matters, so leading zeros aside, a long number is just "too big"
    const trimmed = digits.replace(/^0+(?=.)/, "");
    const num = trimmed.length > 8 ? Infinity : parseInt(digits, s[1] === "x" || s[1] === "X" ? 16 : 10);
    if (num in INVALID_CHARREFS) return INVALID_CHARREFS[num]!;
    if ((num >= 0xd800 && num <= 0xdfff) || num > 0x10ffff) return "�";
    if (invalidCodepoint(num)) return "";
    return String.fromCodePoint(num);
  }
  if (has(s)) return NAMES[s]!;
  // the longest name the text starts with (as the standard says)
  const cps = Array.from(s);
  for (let x = cps.length - 1; x > 1; x--) {
    const head = cps.slice(0, x).join("");
    if (has(head)) return NAMES[head]! + cps.slice(x).join("");
  }
  return "&" + s;
}

export function unescape(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(CHARREF, replace);
}
