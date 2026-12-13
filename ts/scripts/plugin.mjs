// A test Claude Code plugin folder around the .mcpb, to try the TypeScript server in Claude Code:
//   claude --plugin-dir dist/test-plugin
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist", "test-plugin");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf-8"));
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, ".claude-plugin"), { recursive: true });
copyFileSync(join(root, "dist", "day-on-paper.mcpb"), join(out, "day-on-paper.mcpb"));
writeFileSync(join(out, ".claude-plugin", "plugin.json"), JSON.stringify({
  name: "day-on-paper-ts",
  version,
  description: "Test build of Day on Paper's TypeScript server",
  mcpServers: "./day-on-paper.mcpb",
}, null, 2) + "\n");
console.error(`built ${out}`);
