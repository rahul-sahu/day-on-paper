# Trying the TypeScript server

The spike (step 0 of the TypeScript rewrite plan) checked that Claude Desktop runs a Node server from
a `.mcpb` with nothing else installed, that the server finds Chrome (or Edge, Brave, Chromium) for
the PDF, and that PDFium in WebAssembly turns the pages into pictures inside Claude's own Node. Its
two test tools are gone: the bundle now serves the twelve tools of the Python server
(`dayonpaper/server.py`) with the same names, arguments and replies.

It reads and writes the same files as the Python app: `~/.dayonpaper/config.toml`, the papers in
`~/DayOnPaper` (or `DAYONPAPER_OUT`) and the archive in `~/DayOnPaper/archive`. Try it on a test
account, or one where you don't mind the Python app's settings being used.

## Get the test files

Every pull request run of the **TypeScript** workflow has a `day-on-paper-mcpb` download on its page
with `day-on-paper.mcpb` and a `test-plugin` folder. Or build them yourself with Node 22+:

```bash
cd ts && npm ci && npm run pack:mcpb
```

## Claude Desktop

Best on a new macOS user account with no Node, uv or Homebrew (`which node` prints nothing).

1. Double-click `day-on-paper.mcpb`, then Install in Claude Desktop.
2. In a new chat: "Make today's Day on Paper and show it to me."
3. Two page pictures should show, and the PDF should be in `~/DayOnPaper`.

## Claude Code

```bash
claude --plugin-dir path/to/test-plugin
```

Then ask for today's paper. If the server doesn't start, Claude Code needs Node for a plugin's
`.mcpb`, and the plan's fallback (`npx`, which needs Node) applies.

## From a terminal

The bundle is also the command line: `node dist/bundle/server/index.js mcp` serves MCP over stdio,
and `node dist/bundle/server/index.js tool get_daily_quote '{"mood": "good"}'` calls one tool and
prints its JSON, as `dayonpaper tool` does.
