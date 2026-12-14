# Experiment: page three, "Plan for the Day"

A personal test page, not part of the published paper. It adds a third page with a practical
plan for the day: not edge to edge, but with time to get going, buffers after meetings, lunch,
dinner, breaks, a catch-up block, open time and a wind-down.

It is **off by default**. With the switch off, the paper is exactly the same two pages as `main`.

## How it works

- The assistant reads your inbox with its own email tools and adds `day_plan` to the edition:
  tasks with an honest estimate in minutes, a priority (must / should / could) and a one-line
  headline. It writes no times.
- The server works out every time on the page (`plan.ts`), from when you woke up (the time the
  paper is made, unless you say otherwise), today's calendar and the tasks.
- The rules live at the top of `plan.ts` in `RULES`: an hour to get going, tasks padded 25%,
  10 minutes after each meeting, a 15-minute break after 90 minutes of work, lunch near 12:30,
  dinner near 7:00, a 30-minute catch-up block near 4:30, and 45 minutes to wind down.
  A lunch or dinner already on the calendar counts as the meal; a "Focus block" hold counts as
  time for tasks. Tasks that don't fit are listed under "Didn't fit today".

## Turn it on

Set `DAYONPAPER_DAY_PLAN=1` for the MCP server, e.g. in Claude Desktop's config:

```json
"day-on-paper": {
  "command": "node",
  "args": ["/path/to/day-on-paper/ts/dist/bundle/server/index.js", "mcp"],
  "env": { "DAYONPAPER_DAY_PLAN": "1" }
}
```

Build the bundle from this branch first: `cd ts && npm ci && npm run build`. Then ask for
today's paper as usual; `get_newspaper_spec` tells the assistant about `day_plan`.

## Remove it

Everything lives in this folder plus a few lines tagged `EXPERIMENT(day-plan)`:

1. Delete `ts/src/experimental/day-plan/` and `ts/test/day-plan.test.ts`.
2. Remove the lines tagged `EXPERIMENT(day-plan)` in `ts/src/core/build.ts` and
   `ts/src/server/tools.ts` (`grep -rn "EXPERIMENT(day-plan)" ts/src`), and put back
   `const html` and the `> 2` page check.
