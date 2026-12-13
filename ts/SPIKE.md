# TypeScript spike: the go or no-go check

Step 0 of the TypeScript rewrite plan. Before any of Day on Paper is ported, this tiny server checks
the riskiest parts on a real Mac:

1. Claude Desktop starts a Node server from a `.mcpb` with nothing else installed.
2. The server finds Chrome (or Edge, Brave, Chromium) and makes a two-page PDF.
3. PDFium, compiled to WebAssembly, turns the pages into pictures inside Claude's own Node.
4. How long each install takes, from download to the first pictures.

The sample is a stand-in sheet, not the real paper. Nothing here touches `~/.dayonpaper`; files go to
`~/DayOnPaper/spike/`.

## Get the test files

Every pull request run of the **TypeScript** workflow has a `day-on-paper-spike-mcpb` download on its
page with `day-on-paper-spike.mcpb` and a `spike-plugin` folder. Or build them yourself with Node 22+:

```bash
cd ts && npm ci && npm run pack:mcpb
```

## Check 1: Claude Desktop (the 60-second path)

Best on a new macOS user account with no Node, uv or Homebrew (`which node` prints nothing).

1. Start a stopwatch when you click the download.
2. Double-click `day-on-paper-spike.mcpb`, then Install in Claude Desktop.
3. In a new chat: "Run spike_render_sample and show me the pages."
4. Stop the stopwatch when two page pictures show.

Note down: the time, and from the tool's reply `pages` (should be 2), `environment.electron` (set
means Claude's built-in Node ran it), `pdf_seconds` and `pictures_seconds`.

## Check 2: Claude Code

On the same account, with Claude Code installed natively (no Node):

```bash
claude --plugin-dir path/to/spike-plugin
```

Then ask: "Run spike_environment." If the server doesn't start, Claude Code needs Node for a plugin's
`.mcpb`, and the plan's fallback (`npx`, which needs Node) applies. Note which `node` and `exec_path`
it reports.

## Check 3: Cowork

In a Cowork session on the same computer with the plugin loaded, run spike_render_sample and check
that `pdf_path` is under your own home folder and `chrome` is your own browser.

## What decides go or no-go

- **Go:** check 1 shows two pictures with `electron` set, in about a minute.
- **Stop and rethink:** Claude Desktop can't start the server, or PDFium fails in its Node.
- Checks 2 and 3 don't block the rewrite; they decide what the install lines say.
