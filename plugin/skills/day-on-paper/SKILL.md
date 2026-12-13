---
name: day-on-paper
description: Make the reader's Day on Paper, a printable two-page morning newspaper with their schedule, birthdays, fun news, weather, a haiku and puzzles. Use when they ask for their morning paper, Day on Paper, a printed daily brief, or "print my day", and when they want to set up or change their Day on Paper answers (name, city, interests, puzzles, quotes).
---

# Day on Paper

Day on Paper turns the reader's day into a two-page newspaper they can print. You write the words.
The `day-on-paper` MCP server does everything that must be exact: the rules, prices, weather,
puzzles, layout and the PDF. Never invent a meeting, a birthday, a price or a news story.

## Steps

1. **Read the rules.** Call `get_newspaper_spec` and follow its limits exactly.
2. **Read the reader.** Call `get_reader_profile`. If it returns `setup_needed`, this is their first
   paper. Send one message that opens with its `privacy` line, then lists its five `questions`
   exactly as written, numbered. When they answer, look up their city's latitude, longitude and
   time zone, and call `save_reader_profile`. If it returns `not_available`, tell them in one line
   which puzzles aren't in Day on Paper yet and which two it will print. Then carry on with today's
   paper. When they want to change an answer later, call `save_reader_profile` again with all five.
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
4. **Render.** Call `render_newspaper` with the edition. If it returns `errors`, fix each field it
   names and call it again. If it warns about more than two pages, shorten news summaries and try
   again.
5. **Deliver it** the way the profile's `delivery` says (`both` if it's missing):
   - **`chat`:** call `show_newspaper` with the `pdf_path`. Both pages appear right here.
   - **`print`:** call `print_newspaper` with the `pdf_path`.
   - **`both`:** print it, then call `show_newspaper` too.
   - **If printing fails,** always call `show_newspaper` so the reader still gets today's paper,
     and tell them the `hint` from the failed print in one line.
   - If no PDF engine was found, give the HTML path instead; it prints well from any browser.
   - If the reader says how they want it from now on ("just show it here", "print it too"), call
     `save_delivery_preference`.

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
