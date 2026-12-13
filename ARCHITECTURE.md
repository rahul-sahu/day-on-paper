# How Day on Paper works

Day on Paper makes a two-page morning newspaper on the reader's own computer. There's no hosted
server yet; everything below runs locally. This page is the map: the parts, how they connect, and
the main workflows. It describes `main`.

One rule shapes the whole design: **the AI writes words, code owns facts.** Times, weather, prices,
puzzles, answers and layout come from code. A model only writes news bites, meeting notes, gift
ideas, a lead line and a poem, and the `Edition` schema checks its work before anything is printed.

A second rule keeps it easy to change: **each outside source sits behind its own small layer.**
The engine should never depend on how one provider shapes its data, so a source can be swapped
without touching the rest. The calendar is the first place this matters; see
[Calendar layer](#calendar-layer).

## The big picture

There are two ways to make a paper, and they share one engine.

- **Assistant mode.** An AI app the reader already uses (Claude Desktop, Claude Code, Cowork,
  ChatGPT desktop, Codex, Cursor, LM Studio) runs the `dayonpaper-mcp` server and follows the
  `day-on-paper` skill. The app brings the calendar and news from its own connectors and search.
- **Standalone mode.** The `dayonpaper` command line does everything itself: it fetches news and
  weather, reads Google Calendar, asks a local model (Ollama) or the Claude API to write, and prints
  on a schedule with launchd.

```mermaid
flowchart LR
    subgraph computer ["Reader's computer"]
        subgraph assistant ["Assistant mode"]
            host["AI app<br/>Claude, ChatGPT desktop,<br/>Codex, Cursor, LM Studio"]
            skills["Skills<br/>day-on-paper<br/>schedule-day-on-paper"]
            server["MCP server<br/>dayonpaper-mcp<br/>server.py, 12 tools"]
            host -- follows --> skills
            host -- "stdio, via uvx" --> server
        end
        subgraph standalone ["Standalone mode"]
            cli["Command line<br/>dayonpaper run<br/>cli.py, runner.py"]
            launchd["launchd<br/>dayonpaper schedule<br/>macOS only"]
            launchd --> cli
        end
        subgraph engine ["Shared engine"]
            schema["Edition schema<br/>schema.py"]
            render["Render<br/>render.py + edition.html.j2<br/>puzzles, coupons, forecast"]
            pdf["PDF<br/>pdf.py: headless Chrome"]
            deliver["Deliver<br/>printing.py: CUPS lp<br/>deliver.py: page images, open on screen"]
            config[("~/.dayonpaper/config.toml<br/>mood.json")]
            out[("~/DayOnPaper<br/>HTML + PDF, archive")]
            schema --> render --> pdf --> out
            out --> deliver
        end
        server --> schema
        cli --> schema
        server -. reads, saves .-> config
        cli -. reads .-> config
        printer["Printer"]
        deliver --> printer
    end
    host -- "own connectors:<br/>calendar, web search" --> world(("Internet"))
    server -- "weather, headlines,<br/>stock quotes" --> world
    cli -- "RSS, Open-Meteo, Yahoo,<br/>Google Calendar MCP via npx" --> world
    cli -- "writes the words" --> model["Ollama or<br/>Claude API"]
```

## The parts

| Part | Files | What it does |
|---|---|---|
| Edition schema | `dayonpaper/schema.py` | The contract every model fills. Word limits, time formats and list sizes are checked here, so any model's output fits on two pages. `SPEC` is the rulebook the assistant reads. |
| MCP server | `dayonpaper/server.py` | Exposes the engine to AI apps. Runs over stdio by default, or `--http` for streamable HTTP. |
| Skills and plugin | `plugin/skills/day-on-paper`, `plugin/skills/schedule-day-on-paper`, `plugin/.mcp.json`, `.claude-plugin/marketplace.json` | Step-by-step instructions the AI app follows, and the plugin bundle that installs the skills plus the server in one go. When the skill was added on its own, its first step adds the server to the app's MCP settings and uses `dayonpaper tool` until the app restarts. |
| Setup guide | `docs/SKILL.md` | A "fetch this and follow it" install guide for agents. Served on GitHub Pages with the landing page (`docs/index.html`). |
| Command line | `dayonpaper/cli.py` | `init`, `doctor`, `calendar-auth`, `run`, `mood`, `archive`, `printers`, `schedule`, `unschedule`, `mcp`, and `tool`, which runs any MCP server tool from a terminal and prints JSON. |
| Standalone pipeline | `dayonpaper/runner.py` | Gather, write, check, render, deliver. |
| Data sources | `sources.py` (RSS news, Open-Meteo weather), `calendar_mcp.py` (Google Calendar, read-only), `quotes.py` (Yahoo prices), `occasions.py` (birthdays and anniversaries), `mood.py` (yesterday's mood and the quote) | Facts, all fetched or computed in code. Free sources, no API keys. |
| Writer | `writer.py`, `llm.py` | The only place a model writes. Small single-purpose prompts with JSON schemas, one fix-up retry, then limits enforced in code so the paper always renders. Providers: `ollama`, `claude`, `demo`. |
| Layout | `render.py`, `templates/edition.html.j2`, `puzzles.py`, `coupons.py`, `forecast.py`, `fontcss.py`, `fonts/` | Turns an edition into print-ready HTML with today's puzzles, coupons, the calendar forecast and embedded fonts. |
| PDF | `pdf.py` | Headless Chrome, Edge, Brave or Chromium by default; Playwright or WeasyPrint if set with `DAYONPAPER_PDF_ENGINE`. |
| Delivery | `printing.py`, `deliver.py` | Prints two-sided on US Letter through CUPS (`lp`), renders pages as PNGs for the chat, opens the PDF on screen, and turns printer errors into plain hints. |
| Archive | `archive.py` | Keeps every paper in `~/DayOnPaper/archive`, one folder per day with the PDF and `edition.json` (the day's content and, from format 2, its puzzles), plus an `index.json`. Used by `render_newspaper` and `dayonpaper run`; a failure here never stops the paper. `[archive] enabled = false` turns it off. |
| Schedule | `schedule.py` | Standalone daily run through launchd on macOS. Elsewhere it prints a cron line to use instead. |
| Tests and CI | `tests/`, `.github/workflows/tests.yml` | `pytest` runs every test on each pull request and each push to `main`, on Python 3.11 and 3.13. GitHub's runner has Chrome, so the PDF tests render real pages (`DAYONPAPER_CHROME_NO_SANDBOX` is set there only). `tests/fakes.py` stands in for the Google Calendar server and Ollama. |
| Settings | `config.py` | Reads and saves `~/.dayonpaper/config.toml`: reader, city, interests, puzzles, quote style, people, finance rules, calendar, delivery, printer. |

### MCP server tools

| Tool | Purpose |
|---|---|
| `get_newspaper_spec` | The rules and JSON schema for an edition. Called first. |
| `get_reader_profile` | Saved preferences, or `setup_needed` with five questions and a privacy line. |
| `save_reader_profile` | Saves the setup answers to `config.toml`. |
| `get_weather` | Today's forecast and what to carry. |
| `get_daily_quote` | A public-domain quote for yesterday's mood, in the reader's quote style. |
| `get_quotes` | Real stock prices and the reader's own alert flags. |
| `get_headlines` | RSS headlines, for apps without web search. |
| `render_newspaper` | Validates the edition, makes puzzles, writes HTML and PDF, and keeps a copy in the archive. Returns errors to fix if it doesn't validate. |
| `print_newspaper` | Prints a rendered edition. On failure returns a plain hint and says to show it in the chat. |
| `show_newspaper` | Returns both pages as images plus the PDF path, so the paper appears in the chat. |
| `save_delivery_preference` | Saves `print`, `chat` or `both`. |
| `list_printers` | Printers on this computer and the default. |

## Workflows

### 1. Make a paper in an AI app (assistant mode)

```mermaid
sequenceDiagram
    actor Reader
    participant App as AI app + day-on-paper skill
    participant Conn as App's own connectors
    participant Srv as dayonpaper-mcp
    participant Disk as config.toml and ~/DayOnPaper
    Reader->>App: "Make today's Day on Paper and print it"
    App->>Srv: get_newspaper_spec
    App->>Srv: get_reader_profile
    Srv->>Disk: read config.toml
    alt first time
        Srv-->>App: setup_needed + 5 questions
        App->>Reader: privacy line + questions
        Reader->>App: answers
        App->>Srv: save_reader_profile
        Srv->>Disk: write config.toml
    end
    App->>Conn: today's calendar, news search
    App->>Srv: get_weather, get_daily_quote, get_quotes
    App->>Srv: render_newspaper(edition)
    Srv->>Disk: keep a copy in the archive
    Srv-->>App: errors to fix, or pdf_path
    alt delivery is print or both
        App->>Srv: print_newspaper(pdf_path)
    end
    alt delivery is chat or both, or printing failed
        App->>Srv: show_newspaper(pdf_path)
        Srv-->>App: page images
        App->>Reader: the paper in the chat
    end
```

### 2. Every morning in an AI app

The `schedule-day-on-paper` skill checks setup, asks the time, picks a printer, makes one paper
while the reader is there (so permission prompts come up now), then creates a local scheduled task
in the app's own scheduler (Claude Desktop or Cowork, ChatGPT or Codex desktop). The task's prompt
holds everything the run needs, since nobody is there to answer. If the run starts more than three
hours late (the computer was asleep), it shows the paper instead of printing it. It only runs
while the app is open and the computer is awake. Cloud schedules can't reach the local server or
printer.

### 3. Standalone run (`dayonpaper run`)

```mermaid
flowchart TD
    start(["dayonpaper run<br/>by hand or launchd"]) --> gather
    subgraph gather ["1. Gather, code only"]
        news["News: RSS feeds<br/>world, fun, interests, city"]
        weather["Weather: Open-Meteo"]
        cal["Calendar: Google Calendar MCP<br/>read-only, via npx"]
        people["Birthdays: config people<br/>+ contacts calendar"]
        mood["Mood: logged or from<br/>yesterday's meetings, picks the quote"]
        stocks["Stocks: Yahoo, if enabled<br/>+ the reader's rules"]
    end
    gather --> write
    subgraph write ["2. Write, the model's only job"]
        w["News bites, meeting notes,<br/>gift ideas, haiku<br/>Ollama, Claude API or demo"]
    end
    write --> check["3. Check against the Edition schema<br/>one fix-up ask, then fit in code"]
    check --> renderstep["4. Render HTML + PDF<br/>drop news until it fits on 2 pages"]
    renderstep --> keep["Keep a copy in<br/>~/DayOnPaper/archive"]
    keep --> deliverstep{"5. Deliver<br/>delivery.method"}
    deliverstep -- "print or both" --> lp["Print with lp"]
    deliverstep -- "chat or both" --> screen["Open the PDF on screen"]
    lp -- "fails" --> screen
```

`dayonpaper run --demo --no-print` skips the model and the calendar, so anyone can see a paper
without accounts. Demo papers and `--no-archive` runs aren't kept in the archive.

### 4. Install paths

```mermaid
flowchart LR
    reader(["Reader"]) --> which{"Where do they use AI?"}
    which -- "Claude Code" --> plugin["/plugin install from the<br/>rahul-sahu/day-on-paper marketplace"]
    which -- "Cowork" --> plugin
    which -- "Claude Desktop chat,<br/>ChatGPT desktop, LM Studio" --> mcpcfg["Add the uvx server<br/>to the app's MCP config"]
    which -- "Codex, Cursor, Gemini CLI,<br/>other agents" --> skillsadd["npx skills add<br/>the skill adds the server itself"]
    which -- "Any agent that runs commands" --> router["'Fetch docs/SKILL.md and follow it'"]
    which -- "Terminal, own model" --> clone["git clone + pip install -e .<br/>dayonpaper init, doctor, run"]
    which -- "Web, phone, Grok" --> hosted["Not yet: needs the hosted server,<br/>planned after 100 GitHub stars"]
    plugin --> uvx["uvx fetches Python and runs<br/>dayonpaper-mcp from GitHub"]
    mcpcfg --> uvx
    skillsadd --> uvx
    router --> uvx
```

## Calendar layer

The plan is an open-source, local-first calendar API that collects every calendar a person has
and keeps a copy on their own computer. It isn't being built yet. Until then, Day on Paper's
calendar code should be shaped like that API, so switching to it later is a settings change.

**Assistant mode already works this way.** The AI app reads the calendar with its own connectors
and passes plain `schedule` and `all_day` entries in the `Edition`. Nothing there depends on
Google, so assistant mode needs no change.

**Standalone mode doesn't yet.** `runner.py` calls `calendar_mcp.list_events` three times (today,
yesterday, and 16 days of contact birthdays), which runs `npx @cocal/google-calendar-mcp` and
returns Google's own event format. Three places read that format directly:
`calendar_mcp.build_schedule`, `occasions.from_calendar` and `mood.meeting_hours`.

```mermaid
flowchart LR
  subgraph today ["Today (standalone)"]
    r1["runner.py"] -->|"list_events x3"| g1["calendar_mcp.py"]
    g1 --> n1["npx google-calendar-mcp"] --> gc1[("Google Calendar")]
    g1 -->|"Google event format"| u1["build_schedule, occasions, mood"]
  end
  subgraph planned ["Planned"]
    r2["runner.py"] -->|"day, events, birthdays"| cl["Calendar layer (one interface)"]
    cl --> s1["Google source (today's npx code)"]
    cl --> s2["ICS source"]
    cl -.->|"later"| s3["Local calendar API"]
    cl -->|"one event shape"| u2["build_schedule, occasions, mood"]
  end
```

### The interface

The layer has the same calls and the same event shape as the planned API, so a source that talks
to that API can drop in later.

| Call | Returns |
|---|---|
| `day(date, tz)` | Timed and all-day events for one day, across the chosen calendars |
| `events(start, end, kinds)` | Events in a range (yesterday's meetings, upcoming birthdays) |
| `status()` | Whether the source is set up and signed in (used by `dayonpaper doctor`) |

Each event is one plain record: `id`, `title`, `start`, `end`, `all_day`, `status`,
`my_response`, `attendees` (name, email, is_me, is_room), `description`, `location`, `recurring`,
`kind` (event or birthday) and `source`. The Google source turns Google's format into this record;
nothing else in Day on Paper reads Google's format. A config key such as
`[calendar] source = "google"` picks the source.

### What the change would take

This is planned, not done. It touches standalone mode only:

- Split `calendar_mcp.py` into the layer and a Google source.
- Change `build_schedule`, `occasions.from_calendar` and `mood.meeting_hours` to read the plain
  record.
- Point `runner.py`'s three calendar calls and `doctor` and `calendar-auth` in `cli.py` at the layer.
- Add a fake source for tests and update `tests/test_local.py`, `tests/test_fixes.py` and
  `tests/fakes.py`.

## Where things are saved

| What | Where |
|---|---|
| Reader settings and setup answers | `~/.dayonpaper/config.toml` |
| Mood log | `~/.dayonpaper/mood.json` |
| Google Calendar sign-in (standalone) | `~/.dayonpaper/gcp-oauth.keys.json` and the calendar server's own token file |
| Every paper kept | `~/DayOnPaper/archive/YEAR/YYYY-MM-DD/` (`paper.pdf`, `edition.json`) and `archive/index.json` |
| Papers (HTML and PDF) | `~/DayOnPaper` for the MCP server (or `DAYONPAPER_OUT`); the config's `output_dir` for the command line |
| Daily schedule (standalone, macOS) | `~/Library/LaunchAgents/com.dayonpaper.daily.plist` and `~/DayOnPaper/logs` |

Nothing is sent to a Day on Paper server; there isn't one. Network calls go only to public news
feeds, Open-Meteo, Yahoo prices (if stocks are on), Lichess (if chosen for chess) and, in
standalone mode, Google Calendar and the chosen model.

## Known limits

- **Windows isn't supported.** Printing uses CUPS `lp`, the schedule uses launchd, and dates use
  `%-d`, none of which work on Windows.
- **Paper size is US Letter**, set in `printing.py`.
- **No hosted server yet**, so web and phone apps and Grok can't use Day on Paper.
- **Two output folders.** The MCP server and the command line can write to different folders if
  `output_dir` was changed in the config.

## Keeping this page current

When a pull request adds a part, a tool, a command or a workflow, update the matching table or
diagram here in the same pull request. GitHub draws the diagrams from the `mermaid` blocks, so they
are plain text to edit.
