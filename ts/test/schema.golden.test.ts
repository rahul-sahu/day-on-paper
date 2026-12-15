// The schema on hand-picked edge cases and 300 seeded random editions (test/cases/cases.ts): the
// normalized edition, or which fields fail and why, with our own rules word for word. The results
// are kept in test/golden/schema.json (see test/golden.ts); they matched dayonpaper/schema.py
// (pydantic) case by case before the Python version was removed.
import { afterAll, describe, expect, it } from "vitest";
import { checkEdition, type Checked } from "../src/schema.js";
import { generated, HAND } from "./cases/cases.js";
import { Golden } from "./golden.js";

/** JSON has no inf or nan; spell them out. */
function plain(v: unknown): unknown {
  if (typeof v === "number" && !Number.isFinite(v)) return { nonfinite: Number.isNaN(v) ? "nan" : v > 0 ? "inf" : "-inf" };
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

/** What has to stay the same: the normalized edition, or the error fields, with our own rules word for word. */
function comparable(c: Checked) {
  if (c.ok) return { ok: true, edition: plain(c.edition) };
  return {
    ok: false,
    errors: c.errors
      .map((e) => (e.custom ? `${e.field}: ${e.problem}` : `${e.field}: (type)`))
      .sort(),
  };
}

describe("schema keeps its results", () => {
  const names = Object.keys(HAND);
  const inputs = [...Object.values(HAND), ...generated(300)];
  // undefined values vanish in JSON, as they would coming from a model
  const sent = JSON.parse(JSON.stringify(inputs));
  const golden = new Golden("schema");
  afterAll(() => { expect(golden.finish()).toEqual([]); });

  it.each(names.map((n, i) => [n, i] as const))("%s", (n, i) => {
    expect(golden.check(i, n, comparable(checkEdition(sent[i])))).toBeNull();
  });

  it("300 generated editions", () => {
    const diffs: string[] = [];
    let ok = 0;
    for (let i = names.length; i < sent.length; i++) {
      const c = comparable(checkEdition(sent[i]));
      if (c.ok) ok++;
      const d = golden.check(i, `#${i - names.length}`, c);
      if (d) diffs.push(d);
    }
    expect(diffs).toEqual([]);
    // the mix has to exercise both outcomes, or it proves little
    expect(ok).toBeGreaterThan(20);
    expect(ok).toBeLessThan(280);
  });
});
