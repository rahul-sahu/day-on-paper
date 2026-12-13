// A one-off Claude Code plugin folder around the spike .mcpb, to check how Claude Code runs it:
//   claude --plugin-dir dist/spike-plugin
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist", "spike-plugin");
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, ".claude-plugin"), { recursive: true });
copyFileSync(join(root, "dist", "day-on-paper-spike.mcpb"), join(out, "day-on-paper-spike.mcpb"));
writeFileSync(join(out, ".claude-plugin", "plugin.json"), JSON.stringify({
  name: "day-on-paper-spike",
  version: "0.0.0",
  description: "Test build of Day on Paper's TypeScript server",
  mcpServers: "./day-on-paper-spike.mcpb",
}, null, 2) + "\n");
console.error(`built ${out}`);
