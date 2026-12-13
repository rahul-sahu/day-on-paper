// The bundle's entry: `node index.js mcp` (how Claude starts it), `node index.js tool ...`.
import { main } from "./cli.js";

main(process.argv.slice(2)).then((code) => {
  if (code) process.exitCode = code;
}, (e: unknown) => {
  process.stderr.write(`${e instanceof Error ? e.stack ?? e.message : String(e)}\n`);
  process.exitCode = 1;
});
