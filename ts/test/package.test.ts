// The npm package, the Claude Desktop extension, the Claude Code plugin and the MCP Registry entry
// must all name the same package at the same version, taken from package.json.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VERSION } from "../src/version.js";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf-8");
const json = (rel: string) => JSON.parse(read(rel));
const pkg = json("../package.json");
const manifest = json("../mcpb/manifest.json");
const plugin = json("../../plugin/.claude-plugin/plugin.json");
const mcp = json("../../plugin/.mcp.json");
const server = json("../../server.json");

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

  it("has the plugin, and every install line in the docs, run this exact version of the npm package", () => {
    // Anthropic's plugin directory refuses a dist-tag (@next, @latest) or a range
    expect(mcp.mcpServers[pkg.name]).toEqual({ command: "npx", args: ["-y", `${pkg.name}@${pkg.version}`, "mcp"] });
    const plugin = readdirSync(new URL("../../plugin/", import.meta.url), { recursive: true }).map(String)
      .filter((f) => f.endsWith(".md")).map((f) => `../../plugin/${f}`);
    for (const f of [...plugin, "../README.md", "../../README.md", "../../docs/SKILL.md", "../../docs/index.html"]) {
      const text = read(f);
      if (f.startsWith("../../plugin/")) expect(text, f).not.toMatch(/\buvx?\b|dayonpaper-mcp|git\+https/);
      // a dist-tag or any version: npx's package spec (not `plugin@marketplace` or the git tag python-0.8.0)
      for (const m of text.matchAll(/\bday-on-paper@(next|latest|\d[0-9A-Za-z.-]*[0-9A-Za-z])/g)) expect(m[1], f).toBe(pkg.version);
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
