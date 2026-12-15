// Python's number and date habits that the page prints, checked by hand and on thousands of
// seeded values whose results are kept in test/golden/py.json (see test/golden.ts). Those results
// matched Python itself, value by value, before the Python version was removed.
import { describe, expect, it } from "vitest";
import { divmod, pyFixed, pyFloat, pyRound, pyStr, pySum, strftime, toordinal, weekday } from "../src/render/py.js";
import { esc } from "../src/render/html.js";
import { fromordinal } from "../src/logic/py.js";
import { Golden } from "./golden.js";

describe("Python's habits, by hand", () => {
  it("'%.Nf' rounds the exact binary value, ties to even, and keeps -0", () => {
    expect([0.5, 1.5, 2.5, -0.5, -2.5].map((x) => pyFixed(x, 0))).toEqual(["0", "2", "2", "-0", "-2"]);
    expect(pyFixed(-0.4, 0)).toBe("-0");
    expect(pyFixed(-0, 2)).toBe("-0.00");
    expect(pyFixed(0.125, 2)).toBe("0.12");  // an exact tie
    expect(pyFixed(0.375, 2)).toBe("0.38");  // an exact tie, to even
    expect(pyFixed(2.675, 2)).toBe("2.67");  // 2.67499999... in binary
    expect(pyFixed(1.005, 2)).toBe("1.00");
    expect(pyFixed(1e22, 2)).toBe("10000000000000000000000.00"); // toFixed would give "1e+22"
    expect(pyFixed(5e-324, 2)).toBe("0.00");
  });

  it("'%+.2f' signs, and inf and nan are spelled out", () => {
    expect(pyFixed(0, 2, { plus: true })).toBe("+0.00");
    expect(pyFixed(-0, 2, { plus: true })).toBe("-0.00");
    expect(pyFixed(-0.004, 2, { plus: true })).toBe("-0.00");
    expect(pyFixed(1.239, 2, { plus: true })).toBe("+1.24");
    expect(pyFixed(Infinity, 2, { plus: true })).toBe("+inf");
    expect(pyFixed(-Infinity, 0)).toBe("-inf");
    expect(pyFixed(NaN, 2, { plus: true })).toBe("+nan");
    expect(pyFixed(NaN, 0)).toBe("nan");
  });

  it("'{:,.0f}' groups thousands", () => {
    expect(pyFixed(1234567.5, 0, { commas: true })).toBe("1,234,568");
    expect(pyFixed(1234566.5, 0, { commas: true })).toBe("1,234,566");
    expect(pyFixed(-999.5, 0, { commas: true })).toBe("-1,000");
    expect(pyFixed(999.4, 0, { commas: true })).toBe("999");
    expect(pyFixed(-0.4, 0, { commas: true })).toBe("-0");
  });

  it("round() and str() of a float", () => {
    expect(pyFloat(pyRound(2.675, 2))).toBe("2.67");
    expect(pyFloat(pyRound(0.125, 2))).toBe("0.12");
    expect(pyFloat(pyRound(-0.001, 2))).toBe("-0.0");
    expect(pyFloat(pyRound(100, 2))).toBe("100.0");
    expect(pyFloat(pyRound(33.333333, 2))).toBe("33.33");
    expect([1e16, 1.5e-5, 0.0001, 123456789012345.6, 1e22, -2.5].map(pyFloat))
      .toEqual(["1e+16", "1.5e-05", "0.0001", "123456789012345.6", "1e+22", "-2.5"]);
    expect([Infinity, -Infinity, NaN].map(pyFloat)).toEqual(["inf", "-inf", "nan"]);
  });

  it("sum() of floats is compensated, as from Python 3.12", () => {
    expect(pySum([0.1, 0.2, 0.3])).toBe(0.6);             // a plain loop gives 0.6000000000000001
    expect(pySum([1e100, 1, -1e100])).toBe(1);
    expect(Object.is(pySum([-0]), 0)).toBe(true);          // the int 0 it starts from eats the sign
    expect(pySum([Infinity, 1])).toBe(Infinity);
    expect(pySum([])).toBe(0);
  });

  it("str() of other values, floor division and escaping", () => {
    expect([null, true, false, 3, -0, 2.5, undefined, "x"].map(pyStr)).toEqual(["None", "True", "False", "3", "-0.0", "2.5", "", "x"]);
    expect(divmod(-7, 60)).toEqual([-1, 53]);
    expect(esc(`<a href="x">Tom & Jerry's</a>`)).toBe("&lt;a href=&#34;x&#34;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;");
  });

  it("dates: ordinals, weekdays and strftime without zero padding", () => {
    expect(toordinal("0001-01-01")).toBe(1);
    expect(toordinal("1970-01-01")).toBe(719163);
    expect(weekday("2026-12-13")).toBe(6); // a Sunday
    expect(strftime("2026-12-03", "%A, %B %-d, %Y")).toBe("Thursday, December 3, 2026");
    expect(strftime("0005-03-01", "%Y")).toBe("5"); // as Python on glibc here; some Python builds pad to "0005"
  });
});

// 10 to the k as the kept results saw it. Node 22's ** gave 10^-5 and 10^-4 one step short of the
// nearest double, and Node 24's gives the nearest, so the inputs are pinned to what Python was checked on.
const P10 = (k: number) => (k === -5 ? 9.999999999999999e-6 : k === -4 ? 9.999999999999999e-5 : Number(`1e${k}`));

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

describe("Python's habits, kept", () => {
  it("formats, rounds, sums and dates thousands of values the same", () => {
    const r = rng(42);
    const nums: number[] = [0, -0, 0.5, -0.5, 1.5, 2.5, 0.125, 0.375, 2.675, 1.005, 1e22, -1e22, 5e-324, 1.7976931348623157e308,
      Infinity, -Infinity, NaN, 0.005, 0.015, 0.025, -0.005, 999.5, 1e15 + 0.5, 2 ** 53, 123456.785];
    for (let i = 0; i < 3000; i++) {
      const kind = i % 6;
      if (kind === 0) nums.push((Math.floor(r() * 20000) - 10000) / 8);             // exact ties at 0 and 2 places
      else if (kind === 1) nums.push((Math.floor(r() * 2e6) - 1e6) / 1000);         // prices with 3 decimals
      else if (kind === 2) nums.push((r() - 0.5) * P10(Math.floor(r() * 30 - 10))); // every magnitude
      else if (kind === 3) nums.push(Math.round((r() - 0.5) * 2e4) / 200);           // x.xx5 cases
      else if (kind === 4) nums.push((100 * Math.floor(r() * 1440)) / Math.floor(600 + r() * 840)); // day-bar positions
      else nums.push(r() * 1e7 * (r() < 0.5 ? -1 : 1));
    }
    const sums: number[][] = Array.from({ length: 500 }, () =>
      Array.from({ length: 1 + Math.floor(r() * 6) }, () => (r() - 0.5) * P10(Math.floor(r() * 12 - 2)) * (r() < 0.1 ? 1e15 : 1)));
    sums.push([1e308, 1e308, -1e308], [0.1, 0.2, 0.3], [-0], [-0, -0], [NaN, 1], [Infinity, -Infinity]);
    // years from 1000 on: below that, Python builds differ on padding %Y ("5" or "0005")
    const Y1000 = 364878;
    const days = [Y1000, Y1000 + 59, 730179, 730180, 719163, 739598, 3652059,
      ...Array.from({ length: 500 }, () => Y1000 + Math.floor(r() * (3652059 - Y1000)))];

    const golden = new Golden("py");
    const diffs: string[] = [];
    let i = 0;
    const check = (label: string, v: unknown) => { const d = golden.check(i++, label, v); if (d) diffs.push(d); };
    for (const x of nums) {
      check(`${x}`, [pyFixed(x, 0), pyFixed(x, 2), pyFixed(x, 2, { plus: true }), pyFixed(x, 0, { commas: true }),
        pyFloat(pyRound(x, 2)), pyFloat(pyRound(x, 1)), pyFloat(x)]);
    }
    for (const xs of sums) check(`sum ${xs}`, pyFloat(pySum(xs)));
    for (const n of days) {
      const iso = fromordinal(n);
      if (toordinal(iso) !== n) diffs.push(`day ${n}: ${iso} goes back to ${toordinal(iso)}`);
      check(`day ${n}`, [iso, strftime(iso, "%A, %B %-d, %Y"), weekday(iso)]);
    }
    diffs.push(...golden.finish());
    expect(diffs.slice(0, 20)).toEqual([]);
  });
});
