# day-on-paper

Your day, printed. Day on Paper is an MCP server that lays out, prints and keeps a two-page
morning newspaper: your calendar, birthdays, weather, markets, fun news, a quote and puzzles. Your
AI assistant writes the words; this server does everything that must be exact (the rules, prices,
weather, puzzles, the layout and the PDF), on your own computer.

## Run it

Add it to any MCP client as a local (stdio) server:

```json
{
  "mcpServers": {
    "day-on-paper": { "command": "npx", "args": ["-y", "day-on-paper@latest", "mcp"] }
  }
}
```

Claude Code: `claude mcp add --scope user day-on-paper -- npx -y day-on-paper@latest mcp`

It also works as a command line without an assistant:

```sh
npx day-on-paper@latest start      # your first paper in under a minute
npx day-on-paper@latest setup      # five quick questions to make it yours
npx day-on-paper@latest --help     # everything else
```

Needs Node.js 22 or newer, and Google Chrome (or Chromium) for the PDF. The package has no
dependencies: the server, its fonts and its PDF engine are bundled.

## Privacy

Day on Paper has no server of its own and collects nothing. Your answers are kept in
`~/.dayonpaper`, each day's paper in `~/DayOnPaper` on your computer.

Source, the Claude plugin and full setup: https://github.com/rahul-sahu/day-on-paper (MIT).
