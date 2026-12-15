// Python's number and date habits that the page prints, checked by hand and, where python3 is
// there, against Python itself on thousands of values (DOP_PARITY=require makes Python a must).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { divmod, pyFixed, pyFloat, pyRound, pyStr, pySum, strftime, toordinal, weekday } from "../src/render/py.js";
import { esc } from "../src/render/html.js";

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

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const PY = process.env.DOP_PYTHON ?? "python3";
const havePython = spawnSync(PY, ["-c", "pass"]).status === 0;
if (!havePython && process.env.DOP_PARITY === "require") throw new Error(`${PY} is required for parity tests`);

// Doubles go to Python as their 8 bytes in hex, so -0, subnormals and every last bit survive.
const hex = (x: number) => { const b = Buffer.alloc(8); b.writeDoubleBE(x); return b.toString("hex"); };
const PROGRAM = String.raw`
import json, struct, sys
from datetime import date
d = lambda h: struct.unpack(">d", bytes.fromhex(h))[0]
inp = json.load(sys.stdin)
nums = [[("%.0f" % x), ("%.2f" % x), ("%+.2f" % x), "{:,.0f}".format(x), repr(round(x, 2)), repr(round(x, 1)), repr(x)]
        for x in map(d, inp["nums"])]
# sum() of floats is compensated only from Python 3.12, so an older Python has nothing to compare
sums = [repr(sum(map(d, xs))) for xs in inp["sums"]] if sys.version_info >= (3, 12) else None
days = [[date.fromordinal(n).isoformat(), date.fromordinal(n).strftime("%A, %B %-d, %Y"), date.fromordinal(n).weekday()] for n in inp["days"]]
print(json.dumps({"nums": nums, "sums": sums, "days": days}))
`;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

describe.skipIf(!havePython)("Python's habits, against Python", () => {
  it("formats, rounds, sums and dates thousands of values the same", () => {
    const r = rng(42);
    const nums: number[] = [0, -0, 0.5, -0.5, 1.5, 2.5, 0.125, 0.375, 2.675, 1.005, 1e22, -1e22, 5e-324, 1.7976931348623157e308,
      Infinity, -Infinity, NaN, 0.005, 0.015, 0.025, -0.005, 999.5, 1e15 + 0.5, 2 ** 53, 123456.785];
    for (let i = 0; i < 3000; i++) {
      const kind = i % 6;
      if (kind === 0) nums.push((Math.floor(r() * 20000) - 10000) / 8);             // exact ties at 0 and 2 places
      else if (kind === 1) nums.push((Math.floor(r() * 2e6) - 1e6) / 1000);         // prices with 3 decimals
      else if (kind === 2) nums.push((r() - 0.5) * 10 ** Math.floor(r() * 30 - 10)); // every magnitude
      else if (kind === 3) nums.push(Math.round((r() - 0.5) * 2e4) / 200);           // x.xx5 cases
      else if (kind === 4) nums.push((100 * Math.floor(r() * 1440)) / Math.floor(600 + r() * 840)); // day-bar positions
      else nums.push(r() * 1e7 * (r() < 0.5 ? -1 : 1));
    }
    const sums: number[][] = Array.from({ length: 500 }, () =>
      Array.from({ length: 1 + Math.floor(r() * 6) }, () => (r() - 0.5) * 10 ** Math.floor(r() * 12 - 2) * (r() < 0.1 ? 1e15 : 1)));
    sums.push([1e308, 1e308, -1e308], [0.1, 0.2, 0.3], [-0], [-0, -0], [NaN, 1], [Infinity, -Infinity]);
    // years from 1000 on: below that, Python builds differ on padding %Y ("5" or "0005")
    const Y1000 = 364878;
    const days = [Y1000, Y1000 + 59, 730179, 730180, 719163, 739598, 3652059,
      ...Array.from({ length: 500 }, () => Y1000 + Math.floor(r() * (3652059 - Y1000)))];

    const out = spawnSync(PY, ["-c", PROGRAM], {
      cwd: REPO, input: JSON.stringify({ nums: nums.map(hex), sums: sums.map((xs) => xs.map(hex)), days }), encoding: "utf-8",
      maxBuffer: 64 * 1024 * 1024,
    });
    if (out.status !== 0) throw new Error(out.stderr);
    const py = JSON.parse(out.stdout) as { nums: string[][]; sums: string[] | null; days: [string, string, number][] };

    const diffs: string[] = [];
    nums.forEach((x, i) => {
      const ts = [pyFixed(x, 0), pyFixed(x, 2), pyFixed(x, 2, { plus: true }), pyFixed(x, 0, { commas: true }),
        pyFloat(pyRound(x, 2)), pyFloat(pyRound(x, 1)), pyFloat(x)];
      if (JSON.stringify(ts) !== JSON.stringify(py.nums[i])) diffs.push(`${x}: ts=${ts} py=${py.nums[i]}`);
    });
    const pySums = py.sums;
    if (pySums) sums.forEach((xs, i) => { if (pyFloat(pySum(xs)) !== pySums[i]) diffs.push(`sum ${xs}: ts=${pyFloat(pySum(xs))} py=${pySums[i]}`); });
    days.forEach((n, i) => {
      const [iso, long, wd] = py.days[i]!;
      const ts: [string, string, number] = [iso, strftime(iso, "%A, %B %-d, %Y"), weekday(iso)];
      if (toordinal(iso) !== n || JSON.stringify(ts) !== JSON.stringify([iso, long, wd])) diffs.push(`day ${n}: ts=${toordinal(iso)} ${ts} py=${py.days[i]}`);
    });
    expect(diffs.slice(0, 20)).toEqual([]);
  });
});
