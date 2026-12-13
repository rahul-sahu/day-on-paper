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

Day on Paper runs on your own computer and uses the calendar you've already connected to your AI
app. You need [uv](https://docs.astral.sh/uv/) (it fetches Python for you) and Google Chrome for
the PDF.

### Step 1: install and get today's paper (under a minute)

**Easiest:** paste this into Claude Code, Codex, Cursor or any agent that can run commands:

> Set up Day on Paper for me: fetch https://rahul-sahu.github.io/day-on-paper/SKILL.md and follow it.

Or install it yourself:

| Where | How |
|---|---|
| Claude Code | `/plugin install day-on-paper --marketplace rahul-sahu/day-on-paper` |
| Claude Desktop and Cowork | Customize › Plugins › Add marketplace › `rahul-sahu/day-on-paper` (Cowork), or add the server below in Settings › Developer › Edit Config (chat) |
| ChatGPT desktop app | Settings › MCP servers › Add server › STDIO, command `uvx`, arguments `--from git+https://github.com/rahul-sahu/day-on-paper dayonpaper-mcp` |
| Codex, Cursor, Gemini CLI and other agents | `npx skills add rahul-sahu/day-on-paper`. The first time you ask for a paper, the skill adds the server below to the agent's MCP settings for you |
| LM Studio | Add the server below to `mcp.json` (Program tab) |

The server, for any MCP config:

```json
{ "mcpServers": { "day-on-paper": { "command": "uvx", "args": ["--from", "git+https://github.com/rahul-sahu/day-on-paper", "dayonpaper-mcp"] } } }
```

Then ask: **"Make today's Day on Paper and print it."** You get a paper right away, with no
questions first. No printer, or printing fails? It shows up right in the chat instead. Say "just
show it here from now on" to skip printing.

No AI app? One command makes today's paper and opens it:

```bash
uv tool install git+https://github.com/rahul-sahu/day-on-paper && dayonpaper start
```

### Step 2: make it yours (about 2 minutes)

After the first paper, Day on Paper offers five quick questions: your name, your city, your
interests, the puzzles you like and the kind of quotes you prefer. In the terminal it's
`dayonpaper setup`. Your meetings come from the calendar you've already connected to your AI app.

### Step 3: every morning (about a minute)

Ask **"Print my Day on Paper every morning at 7."** The Claude and ChatGPT desktop apps then make
and print it on their own, while the app is open and the computer is awake. In the terminal it's
`dayonpaper schedule 07:00`.

**Privacy:** Day on Paper has no server and collects nothing. Your answers are saved in a file on
your own computer, each day's paper is kept in a folder on that same computer, and your calendar is
read through the tools you already use.

Using Claude or ChatGPT on the web or phone, or Grok? Those apps can only reach a hosted server,
which comes once the project reaches 100 stars.

## Setup

You'll need a Mac or Linux (Windows isn't supported yet), Python 3.11+, and Google Chrome (or Edge, Brave or
Chromium), which turns the paper into a PDF. Nothing else to install.

```bash
git clone https://github.com/rahul-sahu/day-on-paper.git && cd day-on-paper
python3 -m venv .venv && source .venv/bin/activate
pip install -e .
dayonpaper start                    # step 1: today's paper in under a minute, no AI or accounts needed
dayonpaper setup                    # step 2: five quick questions, saved to ~/.dayonpaper/config.toml
```

Then pick how the paper gets written.

### Option A: with Claude

**Claude Desktop** (uses the calendar and apps you've already connected in Claude):

1. Add this to `~/Library/Application Support/Claude/claude_desktop_config.json`, using the path from `which dayonpaper-mcp`:
   ```json
   { "mcpServers": { "day-on-paper": { "command": "/full/path/to/.venv/bin/dayonpaper-mcp" } } }
   ```
2. Restart Claude Desktop and ask: **"Make today's Day on Paper and print it."**

**Or fully automatic with the Claude API:** set `provider = "claude"` in your config,
run `pip install -e ".[claude]"` and `export ANTHROPIC_API_KEY=...`, then follow the calendar and schedule steps below.

### Option B: with local AI (private, free, offline)

1. Install [Ollama](https://ollama.com) and download a model:
   ```bash
   ollama pull gemma4:e4b          # 16GB Mac; use gemma4:26b if you have 24GB+ RAM
   ```
2. In `~/.dayonpaper/config.toml`, keep `provider = "ollama"`, and install Node (`brew install node`) for the calendar connection.
3. Connect Google Calendar (one time, ~10 minutes):
   - In [Google Cloud Console](https://console.cloud.google.com), create a project and enable the **Google Calendar API**.
   - Under **OAuth consent screen**, choose External and add yourself as a test user.
   - Under **Credentials**, create an **OAuth client ID** (type: Desktop app) and download the JSON.
   - Save it as `~/.dayonpaper/gcp-oauth.keys.json`, then run `dayonpaper calendar-auth`.
4. Check everything and print:
   ```bash
   dayonpaper doctor                # tells you exactly what's missing
   dayonpaper run                   # makes today's paper and prints it two-sided
   dayonpaper schedule 06:00        # every morning from now on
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

Had a rough day? Run `dayonpaper mood tired` at night, and tomorrow's quote will be picked for it.

**Every paper is kept.** Each day's paper is saved in `~/DayOnPaper/archive`, one folder per day:

```
archive/
  index.json            every saved day, oldest first
  2026/2026-12-13/
    paper.pdf           the paper as printed
    edition.json        what was on it: news, schedule, weather, quote, poem, puzzles and more
```

Plain files only, on your computer. Making the same day's paper again replaces that day's copy.
Run `dayonpaper archive` to list them, or set `[archive] enabled = false` in the config to stop
keeping them. The folders are laid out so a future cloud backup and a year-end book of your year
can read them as they are.

## Roadmap

- **Now:** runs locally with Claude (Claude Desktop, Claude Code) or a model on your own computer (Ollama).
- **Next:** a hosted connector, so people on ChatGPT and Grok can add Day on Paper without installing anything. We'll build it once the project reaches 100 GitHub stars.
- **Ideas we'd love help with:** see the [good first issues](https://github.com/rahul-sahu/day-on-paper/labels/good%20first%20issue) and [CONTRIBUTING.md](CONTRIBUTING.md).

## For developers

- [ARCHITECTURE.md](ARCHITECTURE.md) maps the parts and the main workflows, with diagrams.
- `pytest -q` runs the test suite; the calendar and model are faked, so no accounts are needed.
- Every chess puzzle is machine-verified to have exactly one solution (`python tools/gen_chess.py`).
- PDFs are made with headless Chrome by default; set `DAYONPAPER_PDF_ENGINE=playwright` or `weasyprint` to use another engine.
- Fonts (Gelasio, Arimo, Cousine; SIL Open Font License) are embedded in every edition, so it looks the same on any computer.
- The same engine runs as an MCP server (`dayonpaper-mcp`, or `--http` for ChatGPT and Gemini connectors).

MIT licensed. Built with [python-chess](https://python-chess.readthedocs.io), headless Chrome,
[Ollama](https://ollama.com) and the open-source [Google Calendar MCP server](https://github.com/nspady/google-calendar-mcp).

If you print one, we'd love to see it: share a photo in an issue. And if you like it, a ⭐ helps.
