import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOOLS } from "../src/spike/server.js";

describe("mcpb manifest", () => {
  it("describes the tools in the same words as the server", () => {
    const manifest = JSON.parse(readFileSync(new URL("../mcpb/manifest.json", import.meta.url), "utf-8"));
    expect(Object.fromEntries(manifest.tools.map((t: { name: string; description: string }) => [t.name, t.description]))).toEqual(TOOLS);
  });
});
