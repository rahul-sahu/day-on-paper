---
name: setup-day-on-paper
description: Set up Day on Paper, a printable two-page morning newspaper, in the assistant the reader is using, then make today's paper. Use when the reader asks to install, set up or try Day on Paper.
---

# Set up Day on Paper

Day on Paper runs on the reader's own computer for now. This guide installs it in the assistant
you are running in, then hands over to the `day-on-paper` skill. Install nothing the reader didn't
ask for, and tell them what you're about to install before you run it.

## 1. Already set up?

If you can see the `day-on-paper` tools (`get_newspaper_spec`, `render_newspaper`) or the
`day-on-paper` skill, skip to step 4.

## 2. Make sure uv is there

The server runs with `uvx`, which fetches Python by itself. If `uvx --version` fails and you can
run commands, tell the reader you'll install uv, then run the official installer from
docs.astral.sh/uv. If you can't run commands, ask them to install it from there.

## 3. Install for this assistant (pick the first that fits)

| You are running in | Do this |
|---|---|
| Claude Code | `claude plugin install day-on-paper --marketplace rahul-sahu/day-on-paper`, then ask the reader to run `/reload-plugins` |
| Claude Desktop chat | Ask the reader to open Settings, Developer, Edit Config, and add the server below under `mcpServers`, then restart Claude |
| ChatGPT desktop app | Ask the reader to open Settings, MCP servers, Add server, choose STDIO, command `uvx`, arguments `--from git+https://github.com/rahul-sahu/day-on-paper dayonpaper-mcp`, then Restart |
| Codex CLI | Add the server below to `~/.codex/config.toml` as `[mcp_servers.day-on-paper]` with the same command and arguments |
| LM Studio | Ask the reader to add the server below to `mcp.json` from the Program tab |
| Any other agent that can run commands | `npx skills add rahul-sahu/day-on-paper`. The `day-on-paper` skill adds the server the first time it runs, or add the server below to the agent's MCP settings yourself |
| No way to run local tools (web or phone apps) | Tell the reader Day on Paper needs a desktop app for now, and that a hosted version for web, phone and Grok is planned once the project reaches 100 GitHub stars |

The server, for any MCP config:

```json
{
  "day-on-paper": {
    "command": "uvx",
    "args": ["--from", "git+https://github.com/rahul-sahu/day-on-paper", "dayonpaper-mcp"]
  }
}
```

If a step fails, say what failed and give one next step. Don't retry in a loop, and don't get around
a permission prompt.

## 4. Make today's paper

Once the tools show up (a restart may be needed first), follow the `day-on-paper` skill, or if you
only have the tools: call `get_newspaper_spec` and follow its instructions. The reader's calendar
comes from the calendar connector they already use in this assistant.

Make the first paper straight away, before asking anything: the reader should hold it within a
minute. Then offer the next step, one at a time: five quick setup questions from
`get_reader_profile` (about two minutes; save the answers with `save_reader_profile`), then a daily
print time with the `schedule-day-on-paper` skill (about a minute).
