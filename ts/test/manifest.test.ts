import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOOLS } from "../src/server/tools.js";
import { VERSION } from "../src/version.js";

const manifest = JSON.parse(readFileSync(new URL("../mcpb/manifest.json", import.meta.url), "utf-8"));

describe("mcpb manifest", () => {
  it("lists the server's tools in its order and describes them in the same words", () => {
    expect(manifest.tools.map((t: { name: string; description: string }) => [t.name, t.description]))
      .toEqual(Object.entries(TOOLS).map(([name, t]) => [name, t.description]));
  });

  it("has the twelve tools of the Python server", () => {
    expect(Object.keys(TOOLS)).toEqual(["get_newspaper_spec", "get_reader_profile", "save_reader_profile", "get_quotes",
      "render_newspaper", "get_headlines", "get_weather", "get_daily_quote", "print_newspaper", "show_newspaper",
      "save_delivery_preference", "list_printers"]);
  });

  it("carries the app's version", () => {
    expect(manifest.version).toBe(VERSION);
    expect(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf-8")).version).toBe(VERSION);
  });
});
