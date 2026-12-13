// The npm package, the Claude Desktop extension, the TypeScript plugin and the MCP Registry entry
// must all name the same package at the same version, taken from package.json.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VERSION } from "../src/version.js";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf-8");
const json = (rel: string) => JSON.parse(read(rel));
const pkg = json("../package.json");
const manifest = json("../mcpb/manifest.json");
const plugin = json("../../plugin-ts/.claude-plugin/plugin.json");
const mcp = json("../../plugin-ts/.mcp.json");
const server = json("../../server.json");
const tag = /-/.test(pkg.version) || pkg.version.startsWith("0.") ? "next" : "latest";

describe("one version, one name", () => {
  it("stamped everything from package.json (npm run stamp)", () => {
    expect(() => execFileSync(process.execPath, ["scripts/stamp-version.mjs", "--check"], { stdio: "pipe" })).not.toThrow();
  });

  it("gives the server, the extension, the plugin and the registry entry package.json's version", () => {
    expect(VERSION).toBe(pkg.version);
    expect(manifest.version).toBe(pkg.version);
    expect(plugin.version).toBe(pkg.version);
    expect(server.version).toBe(pkg.version);
    expect(server.packages.find((p: any) => p.registryType === "npm").version).toBe(pkg.version);
    expect(server.packages.find((p: any) => p.registryType === "mcpb").identifier)
      .toBe(`https://github.com/rahul-sahu/day-on-paper/releases/download/v${pkg.version}/day-on-paper.mcpb`);
  });

  it("names the same package everywhere", () => {
    expect(pkg.name).toBe("day-on-paper");
    expect(manifest.name).toBe(pkg.name);
    expect(plugin.name).toBe(pkg.name);
    expect(Object.keys(mcp.mcpServers)).toEqual([pkg.name]);
    expect(server.name).toBe(pkg.mcpName);
    expect(server.name).toBe("io.github.rahul-sahu/day-on-paper");
    expect(server.packages.find((p: any) => p.registryType === "npm").identifier).toBe(pkg.name);
  });

  it("has the TypeScript plugin run the npm package from the dist-tag this version publishes under", () => {
    expect(mcp.mcpServers[pkg.name]).toEqual({ command: "npx", args: ["-y", `${pkg.name}@${tag}`, "mcp"] });
    for (const f of readdirSync(new URL("../../plugin-ts/", import.meta.url), { recursive: true }).map(String).filter((f) => f.endsWith(".md"))) {
      const text = read(`../../plugin-ts/${f}`);
      expect(text, f).not.toMatch(/\buvx?\b|dayonpaper-mcp|git\+https/);
      for (const m of text.matchAll(/day-on-paper@(\w+)/g)) expect(m[1], f).toBe(tag);
    }
  });
});

describe("the npm package", () => {
  it("has no runtime dependencies: everything is bundled", () => {
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(pkg.private).toBeUndefined();
  });

  it("ships only the bundle, with its command first in line", () => {
    expect(pkg.bin).toEqual({ "day-on-paper": "dist/bundle/server/index.js" });
    for (const f of pkg.files) expect(f).toMatch(/^dist\/bundle\//);
    expect(read("../scripts/build.mjs")).toContain("#!/usr/bin/env node");
    expect(pkg.repository).toEqual({ type: "git", url: "git+https://github.com/rahul-sahu/day-on-paper.git", directory: "ts" });
    expect(pkg.engines.node).toBe(">=22");
  });
});
