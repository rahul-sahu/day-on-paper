# Day on Paper plugin

Your day, printed: a fun two-page morning newspaper with your schedule, birthdays, good news,
weather, a haiku and puzzles, written by Claude and laid out by the Day on Paper MCP server on your
own computer.

- **Needs:** [Node.js](https://nodejs.org/) 22 or newer and Google Chrome (for the PDF). The
  server is the `day-on-paper` npm package, which the plugin starts with `npx -y day-on-paper@latest mcp`.
- **Install:** `claude plugin install day-on-paper --marketplace rahul-sahu/day-on-paper`
- **Use it:** ask "Make today's Day on Paper and print it." The first time, it asks five quick
  questions (name, city, interests, puzzles, quotes).
- **Every morning:** ask "Print my Day on Paper every morning at 7." It runs while Claude Desktop is
  open and the computer is awake.
- **Privacy:** Day on Paper has no server and collects nothing. Your answers stay in a file on your
  computer, each day's paper is kept in `~/DayOnPaper/archive` on that computer, and your calendar is
  read through your own tools.
- **Works in:** Claude Code and Cowork. Claude chat on the web ignores local servers.

Source and full setup: https://github.com/rahul-sahu/day-on-paper
