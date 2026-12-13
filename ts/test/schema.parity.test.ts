// Runs only when DOP_PARITY is set (the CI parity job pins the Python version), because
// other Python versions parse some malformed dates differently. DOP_PARITY=require also
// makes a missing Python a failure.
// Python is the reference: the same inputs go through dayonpaper/schema.py (pydantic) and
// src/schema.ts (zod), and the results must match. Runs wherever python3 can import pydantic,
// which CI sets up; set DOP_PARITY=require to make a missing Python a failure, not a skip.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { checkEdition, type Checked } from "../src/schema.js";
import { generated, HAND } from "../parity/cases.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const PY = process.env.DOP_PYTHON ?? "python3";
const havePython = spawnSync(PY, ["-c", "import pydantic"], { cwd: REPO }).status === 0;
if (!havePython && process.env.DOP_PARITY === "require") throw new Error(`${PY} with pydantic is required for parity tests`);

function python(inputs: unknown[]): Checked[] {
  const r = spawnSync(PY, ["ts/parity/schema_py.py"], {
    cwd: REPO, input: JSON.stringify(inputs), encoding: "utf-8", env: { ...process.env, PYTHONPATH: REPO },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}

/** JSON has no inf or nan; spell them out the way the Python side does. */
function plain(v: unknown): unknown {
  if (typeof v === "number" && !Number.isFinite(v)) return { nonfinite: Number.isNaN(v) ? "nan" : v > 0 ? "inf" : "-inf" };
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

/** What has to match: the normalized edition, or the error fields, with our own rules word for word. */
function comparable(c: Checked) {
  if (c.ok) return { ok: true, edition: plain(c.edition) };
  return {
    ok: false,
    errors: c.errors
      .map((e) => (e.custom ? `${e.field}: ${e.problem}` : `${e.field}: (type)`))
      .sort(),
  };
}

describe.skipIf(!havePython || !process.env.DOP_PARITY)("schema matches Python", () => {
  const names = Object.keys(HAND);
  const inputs = [...Object.values(HAND), ...generated(300)];
  // undefined values vanish in JSON, so both sides see the same thing
  const sent = JSON.parse(JSON.stringify(inputs));
  // A skipped describe still runs its body, so ask Python only once the tests really run.
  let py: Checked[] = [];
  beforeAll(() => { py = python(sent); });

  it.each(names.map((n, i) => [n, i] as const))("%s", (_n, i) => {
    expect(comparable(checkEdition(sent[i]))).toEqual(comparable(py[i]!));
  });

  it("300 generated editions", () => {
    const diffs: string[] = [];
    for (let i = names.length; i < sent.length; i++) {
      const ts = comparable(checkEdition(sent[i]));
      const p = comparable(py[i]!);
      if (JSON.stringify(ts) !== JSON.stringify(p)) diffs.push(`#${i - names.length}: ts=${JSON.stringify(ts).slice(0, 300)} py=${JSON.stringify(p).slice(0, 300)}`);
    }
    expect(diffs).toEqual([]);
    // the mix has to exercise both outcomes, or it proves little
    const ok = py.slice(names.length).filter((c) => c.ok).length;
    expect(ok).toBeGreaterThan(20);
    expect(ok).toBeLessThan(280);
  });
});
