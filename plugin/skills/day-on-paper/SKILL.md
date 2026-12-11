---
name: day-on-paper
description: Make the reader's Day on Paper, a printable two-page morning newspaper with their schedule, birthdays, fun news, weather, a haiku and puzzles. Use when they ask for their morning paper, Day on Paper, a printed daily brief, or "print my day".
---

# Day on Paper

Day on Paper turns the reader's day into a two-page newspaper they can print. You write the words.
The `day-on-paper` MCP server does everything that must be exact: the rules, prices, weather,
puzzles, layout and the PDF. Never invent a meeting, a birthday, a price or a news story.

## Steps

1. **Read the rules.** Call `get_newspaper_spec` and follow its limits exactly.
2. **Read the reader.** Call `get_reader_profile`. If it says there is no config, ask the reader
   in one short message for their city, two to four news interests, and anyone whose birthday they
   want tracked. Use their answers for today's paper. For a saved setup they can run
   `dayonpaper init` in a terminal (it needs `uv tool install git+https://github.com/rahul-sahu/day-on-paper`).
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
   - **Quote:** call `get_daily_quote`, with how yesterday felt if the reader told you.
   - **Stocks:** only if the profile says finance is enabled, call `get_quotes` and pass `quotes` and
     `flags` in unchanged. Never add buy or sell advice.
   - **Birthdays and anniversaries:** from the profile's people and, if connected, their contacts or
     calendar, for today and the next 15 days. Suggest one gift idea each from what they like.
4. **Render.** Call `render_newspaper` with the edition. If it returns `errors`, fix each field it
   names and call it again. If it warns about more than two pages, shorten news summaries and try
   again.
5. **Hand it over.** Tell the reader where the PDF is (or the HTML, if no PDF engine was found;
   it prints well from any browser). If they asked to print, call `list_printers`, then
   `print_newspaper` with the `pdf_path`. Print only when they asked.

## Notes

- Puzzles and their upside-down answers are made by the server. Don't write your own.
- Keep the tone warm and light. The top quote follows the reader's mood, not a news summary.
- If `render_newspaper` says no PDF engine was found, suggest installing Google Chrome.
