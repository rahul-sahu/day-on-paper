// The bundle's entry and the `dayonpaper` command: `node index.js mcp` (how Claude starts it), `node index.js run`, and the rest of cli.ts.
import { main } from "./cli.js";

main(process.argv.slice(2)).then((code) => {
  if (code) process.exitCode = code;
}, (e: unknown) => {
  process.stderr.write(`${e instanceof Error ? e.stack ?? e.message : String(e)}\n`);
  process.exitCode = 1;
});
