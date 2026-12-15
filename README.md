# Day on Paper

**Your day, printed.** A fun, two-page morning newspaper made just for you: your schedule, your
people, delightful news, and puzzles. Written by AI (Claude, or a model running privately on your
own computer) and printed before you wake up.

<!-- Hero photo slot: add a real photo of a printed paper here (docs/hero.jpg) above the rendered pages. -->

| Page 1 | Page 2 |
|---|---|
| ![page 1](examples/sample.png) | ![page 2](examples/sample-page2.png) |

<sub>The sample uses made-up stories and people. [Download the sample PDF](examples/sample.pdf).</sub>

If Day on Paper makes your mornings better, a ⭐ helps other people find it.

## What's in it

- **A gratitude prompt** to start the day, with a quote picked for how yesterday went
- **Weather**, plus what to bring: umbrella, jacket, coat or sunglasses
- **Your Day**: a "calendar forecast" ("Heavy meeting front, clearing after 3pm"), every event, and short briefs for the important ones
- **Fun news**: quirky, surprising, good-news stories first, tuned to your interests, plus your city
- **Birthdays & anniversaries** for the next 15 days, with gift ideas
- **Your stocks** (optional), with alerts from *your own* rules, never AI advice
- **A haiku** about your day, a **to-do list**, **puzzles** (chess, riddle, sudoku or word search)
- **Tear-off coupons**: a tiny adventure for today, and a compliment to pass on
- **Answers**, printed upside down

AI only writes the words. Schedules, prices, weather, puzzles and layout are handled by code, so
the paper can't invent a meeting or a stock price.

## Your first paper in one minute

Setup comes in three small steps, and you get a paper after the first one.

Day on Paper runs on your own computer (macOS or Linux; Windows isn't supported yet) and uses the
calendar you've already connected to your AI app. You need [Node.js](https://nodejs.org/) 22 or
newer, and Google Chrome (or Edge, Brave or Chromium) for the PDF.

### Step 1: install and get today's paper (under a minute)

**Easiest:** paste this into Claude Code, Codex, Cursor or any agent that can run commands:

> Set up Day on Paper for me: fetch https://rahul-sahu.github.io/day-on-paper/SKILL.md and follow it.

Or install it yourself:

| Where | How |
|---|---|
| Claude Code | `claude plugin install day-on-paper --marketplace rahul-sahu/day-on-paper` |
| Cowork | Customize › Plugins › Add marketplace › `rahul-sahu/day-on-paper` |
| Claude Desktop | Download `day-on-paper.mcpb` from the [newest release](https://github.com/rahul-sahu/day-on-paper/releases) and open it |
| Codex | `codex mcp add day-on-paper -- npx -y day-on-paper@0.9.0 mcp` |
| ChatGPT desktop app | Settings › MCP servers › Add server › STDIO, command `npx`, arguments `-y day-on-paper@0.9.0 mcp` |
| Cursor | Add the server below to `~/.cursor/mcp.json` |
| VS Code | `code --add-mcp '{"name":"day-on-paper","command":"npx","args":["-y","day-on-paper@0.9.0","mcp"]}'` |
| Gemini CLI | Add the server below to `~/.gemini/settings.json` |
| Grok Build | Add the server below to its MCP settings |
| Any other agent or MCP app | Add the server below, or run `npx skills add rahul-sahu/day-on-paper` and the skill adds it the first time you ask for a paper |

The server, for any MCP config:

```json
{ "mcpServers": { "day-on-paper": { "command": "npx", "args": ["-y", "day-on-paper@0.9.0", "mcp"] } } }
```

Then ask: **"Make today's Day on Paper and print it."** You get a paper right away, with no
questions first. No printer, or printing fails? It shows up right in the chat instead. Say "just
show it here from now on" to skip printing.

No AI app? One command makes today's paper and opens it:

```bash
npx -y day-on-paper@0.9.0 start
```

### Step 2: make it yours (about 2 minutes)

After the first paper, Day on Paper offers five quick questions: your name, your city, your
interests, the puzzles you like and the kind of quotes you prefer. In the terminal it's
`npx -y day-on-paper@0.9.0 setup`. Your meetings come from the calendar you've already connected
to your AI app.

### Step 3: every morning (about a minute)

Ask **"Print my Day on Paper every morning at 7."** The Claude and ChatGPT desktop apps then make
and print it on their own, while the app is open and the computer is awake. In the terminal it's
`npx -y day-on-paper@0.9.0 schedule 07:00` (on a Mac; on Linux it gives you a line for `crontab -e`).

**Privacy:** Day on Paper has no server and collects nothing. Your answers are saved in a file on
your own computer, each day's paper is kept in a folder on that same computer, and your calendar is
read through the tools you already use.

Using Claude or ChatGPT on the web or phone? Those apps can only reach a hosted server, which comes
once the project reaches 100 stars.

## Moving from the Python version

Day on Paper was a Python package until 0.8.0; from 0.9.0 it is the `day-on-paper` npm package.

- **Your settings and papers carry over.** The new version reads and writes the same files:
  `~/.dayonpaper/config.toml`, the mood log, your Google OAuth keys, and every paper kept in
  `~/DayOnPaper/archive` (older papers without puzzles included). Your calendar sign-in carries
  over too.
- **Update how your app starts it.** Configs that run
  `uvx --from git+https://github.com/rahul-sahu/day-on-paper dayonpaper-mcp` no longer work: that
  command builds from this repository, which no longer holds the Python version. Replace it with
  `npx -y day-on-paper@0.9.0 mcp`, as in the table above.
  With the Claude Code plugin, run `claude plugin marketplace update day-on-paper`, then
  `claude plugin update day-on-paper@day-on-paper`, and restart Claude Code.
- **Morning printing on a Mac:** run `npx -y day-on-paper@0.9.0 schedule 07:00` once (with your
  own time). It replaces the old morning job. If you installed the Python version with
  `uv tool install`, you can then remove it with `uv tool uninstall day-on-paper`.
- **Not carried over:** the `--http` server mode, and the Playwright and WeasyPrint PDF engines
  (the PDF comes from Chrome, Edge, Brave or Chromium). `chess_source = "lichess"` uses the bundled
  chess puzzles for now.
- **Need the Python version?** The last one stays available:
  `uvx --from git+https://github.com/rahul-sahu/day-on-paper@702f0babfc1b8f43f98a810efd8a57d786c04a8c dayonpaper-mcp`.

## Setup without an AI app

You need [Node.js](https://nodejs.org/) 22 or newer and Google Chrome (or Edge, Brave or
Chromium), which turns the paper into a PDF. Nothing else to install: `npx` fetches Day on Paper.

```bash
npx -y day-on-paper@0.9.0 start     # step 1: today's paper in under a minute, no AI or accounts needed
npx -y day-on-paper@0.9.0 setup     # step 2: five quick questions, saved to ~/.dayonpaper/config.toml
```

To type less, install it once with `npm install -g day-on-paper@0.9.0` and use `day-on-paper start`,
`day-on-paper setup` and so on. (Its own messages still call the command `dayonpaper`.)

Then pick how the paper gets written.

### Option A: with Claude

**Claude Desktop** (uses the calendar and apps you've already connected in Claude): install
`day-on-paper.mcpb` from the [newest release](https://github.com/rahul-sahu/day-on-paper/releases),
then ask: **"Make today's Day on Paper and print it."**

**Or fully automatic with the Claude API:** set `provider = "claude"` under `[model]` in
`~/.dayonpaper/config.toml` and `export ANTHROPIC_API_KEY=...`, then follow the calendar and
schedule steps below.

### Option B: with local AI (private, free, offline)

1. Install [Ollama](https://ollama.com) and download a model:
   ```bash
   ollama pull gemma4:e4b          # 16GB Mac; use gemma4:26b if you have 24GB+ RAM
   ```
2. In `~/.dayonpaper/config.toml`, keep `provider = "ollama"`.
3. Connect Google Calendar (one time, ~10 minutes):
   - In [Google Cloud Console](https://console.cloud.google.com), create a project and enable the **Google Calendar API**.
   - Under **OAuth consent screen**, choose External and add yourself as a test user.
   - Under **Credentials**, create an **OAuth client ID** (type: Desktop app) and download the JSON.
   - Save it as `~/.dayonpaper/gcp-oauth.keys.json`, then run `npx -y day-on-paper@0.9.0 calendar-auth`.
4. Check everything and print:
   ```bash
   npx -y day-on-paper@0.9.0 doctor           # tells you exactly what's missing
   npx -y day-on-paper@0.9.0 run              # makes today's paper and prints it two-sided
   npx -y day-on-paper@0.9.0 schedule 06:00   # every morning from now on (on a Mac)
   ```

The calendar is read-only: Day on Paper can't change anything on it.

## Make it yours

Everything lives in `~/.dayonpaper/config.toml`:

```toml
[news]
interests = ["space", "science", "animals", "food"]
tone = "fun"                        # or "serious"

[[people]]
name = "Mom"
birthday = "1962-12-21"             # include the year to show their age
likes = "gardening, mystery novels"

[puzzles]
prefer = ["chess", "riddle"]        # any two: chess, riddle, sudoku, wordsearch

[finance]
enabled = false                     # turn on to track your stocks
```

Had a rough day? Run `npx -y day-on-paper@0.9.0 mood tired` at night, and tomorrow's quote will be picked for it.

**Every paper is kept.** Each day's paper is saved in `~/DayOnPaper/archive`, one folder per day:

```
archive/
  index.json            every saved day, oldest first
  2026/2026-12-13/
    paper.pdf           the paper as printed
    edition.json        what was on it: news, schedule, weather, quote, poem, puzzles and more
```

Plain files only, on your computer. Making the same day's paper again replaces that day's copy.
Run `npx -y day-on-paper@0.9.0 archive` to list them, or set `[archive] enabled = false` in the config to stop
keeping them. The folders are laid out so a future cloud backup and a year-end book of your year
can read them as they are.

## Roadmap

- **Now:** runs locally with Claude (Claude Desktop, Claude Code), other MCP apps, or a model on your own computer (Ollama).
- **Next:** a hosted connector, so people on ChatGPT and Grok can add Day on Paper without installing anything. We'll build it once the project reaches 100 GitHub stars.
- **Ideas we'd love help with:** see the [good first issues](https://github.com/rahul-sahu/day-on-paper/labels/good%20first%20issue) and [CONTRIBUTING.md](CONTRIBUTING.md).

## For developers

- The code is TypeScript, in [`ts/`](ts/). `cd ts && npm ci && npm test` runs the tests; the
  calendar and model are faked, so no accounts are needed.
- [ARCHITECTURE.md](ARCHITECTURE.md) maps the parts and the main workflows, with diagrams.
- Every chess puzzle in the bundled set was machine-verified, when it was made, to have exactly one
  solution.
- PDFs are made with headless Chrome (or Edge, Brave or Chromium).
- Fonts (Gelasio, Arimo, Cousine; SIL Open Font License) are embedded in every edition, so it looks the same on any computer.
- The same engine runs as an MCP server (`npx -y day-on-paper@0.9.0 mcp`) and as a command line.

MIT licensed. Built with headless Chrome, [PDFium](https://pdfium.googlesource.com/pdfium/),
[Ollama](https://ollama.com) and the open-source [Google Calendar MCP server](https://github.com/nspady/google-calendar-mcp);
the chess puzzles were made and checked with [python-chess](https://python-chess.readthedocs.io).

If you print one, we'd love to see it: share a photo in an issue. And if you like it, a ⭐ helps.
