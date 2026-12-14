---
name: day-on-paper
description: Make the reader's Day on Paper, a printable two-page morning newspaper with their schedule, birthdays, fun news, weather, a haiku and puzzles. Use when they ask for their morning paper, Day on Paper, a printed daily brief, or "print my day", and when they want to set up or change their Day on Paper answers (name, city, interests, puzzles, quotes).
---

# Day on Paper

Day on Paper turns the reader's day into a two-page newspaper they can print. You write the words.
The `day-on-paper` MCP server does everything that must be exact: the rules, prices, weather,
puzzles, layout and the PDF. Never invent a meeting, a birthday, a price or a news story.

## Steps

0. **Have the tools.** If you can see the `day-on-paper` tools (`get_newspaper_spec`,
   `render_newspaper`), go to step 1. If not, Day on Paper was added as a skill only (for example
   with `npx skills add`) and its local server isn't connected yet. Set it up:
   - Tell the reader in one line that Day on Paper needs its small local server, and that you're
     adding it to this assistant's settings. It runs with `npx`, which comes with Node.js 22 or
     newer; if `node --version` fails or shows an older version, ask them to install Node.js from
     nodejs.org.
   - Add the server, using the first line that fits:

     | You are running in | Do this |
     |---|---|
     | Claude Code | `claude mcp add --scope user day-on-paper -- npx -y day-on-paper@next mcp` |
     | Codex CLI | `codex mcp add day-on-paper -- npx -y day-on-paper@next mcp` |
     | Another agent | Add the server below under `mcpServers` in its MCP settings file (Gemini CLI: `~/.gemini/settings.json`; Cursor: `~/.cursor/mcp.json`) |
     | You can't run commands or edit files | Ask the reader to add the server below to this app's MCP settings |

     ```json
     "day-on-paper": {"command": "npx", "args": ["-y", "day-on-paper@next", "mcp"]}
     ```

   - The tools appear after the assistant restarts. Don't make the reader wait for today's paper:
     until then, run each tool in the steps below from the terminal, with the same name and
     arguments, and read its JSON output:
     `npx -y day-on-paper@next tool <name> '<arguments as JSON>'`.
     For long arguments, such as `render_newspaper`'s `{"edition": {...}}`, write them to a file
     and pass `@that-file.json` instead.

1. **Read the rules.** Call `get_newspaper_spec` and follow its limits exactly.
2. **Read the reader.** Call `get_reader_profile`. If it returns `first_paper`, nothing is saved
   yet. Don't ask anything now: the reader should hold their first paper within a minute. Use the
   defaults it returns, plus their name and city if they already said them in this chat, and carry
   on. If the profile has no city, leave the weather and local news out.
3. **Gather today.**
   - **Calendar:** use the calendar tools the reader already connected (for example Google
     Calendar). List today's events in their time zone. Mark at most three as important and add a
     short "why it matters" note to those. If no calendar is connected, say so and leave the
     schedule empty rather than guessing.
   - **News:** use your web search, or `get_headlines` if you have none. Prefer fun, surprising and
     good-news stories that match their interests, plus one or two from their city. Every bite
     needs a real source name.
   - **Weather:** call `get_weather` with the city's latitude and longitude and pass the result in
     unchanged.
   - **Quote:** call `get_daily_quote`, with how yesterday felt if the reader told you. It uses their
     saved quote style.
   - **Stocks:** only if the profile says finance is enabled, call `get_quotes` and pass `quotes` and
     `flags` in unchanged. Never add buy or sell advice.
   - **Birthdays and anniversaries:** from the profile's people and, if connected, their contacts or
     calendar, for today and the next 15 days. Suggest one gift idea each from what they like.
   - **Page three, only if `get_newspaper_spec` says it is ON:** read today's inbox (and
     yesterday's unanswered mail) with the email tools the reader connected, and list what needs
     doing today as `day_plan.tasks`, each with an honest estimate in minutes. The server works out
     every time on the page. If no email is connected, use the to-dos the reader mentioned, and say
     in one line that connecting their email lets page three plan around it.
4. **Render.** Call `render_newspaper` with the edition. If it returns `errors`, fix each field it
   names and call it again. If it warns about more pages than expected (two, or three with page
   three), shorten news summaries and try again.
5. **Deliver it** the way the profile's `delivery` says (`both` if it's missing):
   - **`chat`:** call `show_newspaper` with the `pdf_path`. Both pages appear right here.
   - **`print`:** call `print_newspaper` with the `pdf_path`.
   - **`both`:** print it, then call `show_newspaper` too.
   - **If printing fails,** always call `show_newspaper` so the reader still gets today's paper,
     and tell them the `hint` from the failed print in one line.
   - If no PDF engine was found, give the HTML path instead; it prints well from any browser.
   - If the reader says how they want it from now on ("just show it here", "print it too"), call
     `save_delivery_preference`.
6. **Offer the next step, one at a time.** Setup comes in small steps after the reader already has a
   paper, never before. End your message with at most one offer, only the first that applies:
   - **The profile said `first_paper`:** "Want the next one to be yours? Five quick questions, about
     two minutes." On yes, send one message that opens with the profile's `privacy` line, then lists
     its five `questions` exactly as written, numbered. When they answer, look up their city's
     latitude, longitude and time zone and call `save_reader_profile`. If it returns `not_available`,
     tell them in one line which puzzles aren't in Day on Paper yet and which two it will print.
     If no calendar is connected in this app, add one line saying that connecting their calendar
     here puts their meetings in the paper.
   - **You just saved their answers:** "Want it every morning? Tell me a time, about a minute." On
     yes, follow the `schedule-day-on-paper` skill.
   - If they say no or ignore an offer, don't repeat it in this chat. When they want to change an
     answer later, call `save_reader_profile` again with all five.

## Notes

- Day on Paper has no server and collects nothing. If the reader asks about privacy, say that their
  answers stay in `~/.dayonpaper/config.toml` on their computer, each paper is kept in
  `~/DayOnPaper/archive` on that computer (render_newspaper returns the folder under `archive`), their
  calendar is read through their own tools, and the paper only looks up public news, the weather for their city and, if they turned
  stocks on, prices.
- To make and print the paper every morning on its own, use the `schedule-day-on-paper` skill.
- Puzzles and their upside-down answers are made by the server. Don't write your own.
- Keep the tone warm and light. The top quote follows the reader's mood, not a news summary.
- If `render_newspaper` says no PDF engine was found, suggest installing Google Chrome.
- If printing keeps failing, offer to switch their delivery to `chat` with `save_delivery_preference`.
- **Page three, "Plan for the Day", is optional and off by default.** When the reader asks for help
  planning their day, or to turn it on or off, call `save_day_plan_preference` (with their bedtime
  if they say it). When on, each paper gets a third page: a practical plan from when they woke up,
  their calendar and their email, with buffers, breaks, meals, a catch-up block and a wind-down.
