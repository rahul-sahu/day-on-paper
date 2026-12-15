// Kept results for the large case suites (schema, page, logic, number habits, the computer's side,
// the MCP server and the standalone run). Each suite's results were compared, case by case, with
// the Python version Day on Paper was ported from, before that version was removed; these files
// keep a short SHA-256 of every result from then, so any change in what the port gives shows up.
//
// After a change that is meant to change results, look at what changed, then write the files again:
//   DOP_GOLDEN=write npx vitest run test/*.golden.test.ts
// and commit test/golden/*.json with the change, saying why the results moved.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const WRITE = process.env.DOP_GOLDEN === "write";

/** A result's digest: the text itself, or its JSON. */
export const digest = (v: unknown) =>
  createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v) ?? "undefined").digest("hex").slice(0, 16);

export class Golden {
  private readonly file: URL;
  private readonly want: string[];
  private readonly got: string[] = [];

  constructor(readonly suite: string) {
    this.file = new URL(`./golden/${suite}.json`, import.meta.url);
    this.want = WRITE ? [] : (JSON.parse(readFileSync(this.file, "utf-8")) as { digests: string[] }).digests;
  }

  /** Check the i-th result against the kept one: null, or what differs. */
  check(i: number, label: string, value: unknown): string | null {
    const d = digest(value);
    this.got[i] = d;
    if (WRITE || this.want[i] === d) return null;
    const text = typeof value === "string" ? value : JSON.stringify(value) ?? "undefined";
    return `${label}: kept ${this.want[i] ?? "(no result kept)"}, now ${d}: ${text.slice(0, 600)}`;
  }

  /** After every case: the number of cases must match too; in write mode, write the file. */
  finish(): string[] {
    if (WRITE) {
      mkdirSync(new URL("./golden/", import.meta.url), { recursive: true });
      // one digest a line, so a change shows as the lines of the cases it moved
      writeFileSync(this.file, `{"suite": ${JSON.stringify(this.suite)}, "cases": ${this.got.length}, "digests": [\n` +
        this.got.map((d) => JSON.stringify(d)).join(",\n") + "\n]}\n");
      return [];
    }
    return this.got.length === this.want.length ? [] : [`${this.suite}: ${this.got.length} cases now, ${this.want.length} kept`];
  }
}
