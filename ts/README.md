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
    "day-on-paper": { "command": "npx", "args": ["-y", "day-on-paper@next", "mcp"] }
  }
}
```

Claude Code: `claude mcp add --scope user day-on-paper -- npx -y day-on-paper@next mcp`

It also works as a command line without an assistant:

```sh
npx day-on-paper@next start      # your first paper in under a minute
npx day-on-paper@next setup      # five quick questions to make it yours
npx day-on-paper@next --help     # everything else
```

Needs Node.js 22 or newer, and Google Chrome (or Chromium) for the PDF. The package has no
dependencies: the server, its fonts and its PDF engine are bundled.

## Page three (optional)

Ask your assistant to turn on "Plan for the Day" and every paper gets a third page: a practical plan
for the day from when you woke up, your calendar and the tasks it finds in your email, with
buffers after meetings, breaks, lunch, dinner, a catch-up block and a wind-down. The assistant
lists the tasks; the server works out every time. Off by default.

## Privacy

Day on Paper has no server of its own and collects nothing. Your answers are kept in
`~/.dayonpaper`, each day's paper in `~/DayOnPaper` on your computer.

Source, the Claude plugin and full setup: https://github.com/rahul-sahu/day-on-paper (MIT).
