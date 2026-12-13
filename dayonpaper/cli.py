"""`dayonpaper` command line.

  dayonpaper init             write ~/.dayonpaper/config.toml
  dayonpaper calendar-auth    one-time Google sign-in for the calendar server
  dayonpaper doctor           check model, calendar, printer, PDF engine
  dayonpaper run              make (and print) today's paper
  dayonpaper run --demo       no model, no calendar: see the paper in 30 seconds
  dayonpaper mood tired       log how today felt (great, good, meh, tired, stressed)
  dayonpaper archive          list the papers kept in ~/DayOnPaper/archive
  dayonpaper printers         list printers
  dayonpaper schedule 06:00   print every morning (macOS)
  dayonpaper unschedule
  dayonpaper mcp              run the MCP server (for Claude Desktop etc.)
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path

import httpx

from . import config as config_mod


def _doctor(cfg) -> int:
    ok = True

    def line(good, msg, fix=""):
        nonlocal ok
        ok &= bool(good)
        print(("  ✓ " if good else "  ✗ ") + msg + ("" if good or not fix else f"\n      → {fix}"))

    print("Day on Paper doctor")
    m = cfg.model
    if m.get("provider") == "ollama":
        try:
            tags = httpx.get(m.get("ollama_url", "http://localhost:11434").rstrip("/") + "/api/tags", timeout=3).json()
            names = [t["name"] for t in tags.get("models", [])]
            line(True, "Ollama is running")
            want = m.get("name", "")
            line(any(n == want or n.split(":")[0] == want for n in names), f"model {want} is pulled", f"ollama pull {want}")
        except Exception:
            line(False, "Ollama is running", "Install from ollama.com and open the app (or `ollama serve`)")
    elif m.get("provider") == "claude":
        line(bool(os.environ.get("ANTHROPIC_API_KEY")), "ANTHROPIC_API_KEY is set", "export ANTHROPIC_API_KEY=...")
    else:
        line(True, "demo mode (no model)")

    cal = cfg.calendar
    if cal.get("enabled"):
        line(shutil.which(cal.get("command", "npx")), f"{cal.get('command', 'npx')} is installed", "brew install node")
        cred = Path(cal.get("credentials", "")).expanduser()
        line(cred.exists(), f"Google OAuth credentials at {cred}",
             "Create a Desktop OAuth client in Google Cloud (Calendar API enabled), download the JSON to this path")
        tok = Path(os.environ.get("GOOGLE_CALENDAR_MCP_TOKEN_PATH",
                                  Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "google-calendar-mcp" / "tokens.json"))
        line(tok.exists(), "signed in to Google Calendar", "dayonpaper calendar-auth")
    else:
        line(True, "calendar disabled")

    from .pdf import available, find_chrome
    engines = available()
    line(bool(engines), "PDF engine: " + (f"{engines[0]}" + (f" ({find_chrome()})" if engines[0] == "chrome" else "") if engines else "none"),
         "Install Google Chrome (or Edge/Brave/Chromium); nothing else needed")

    if cfg.printer.get("enabled"):
        from .printing import list_printers
        lp = list_printers()
        want = cfg.printer.get("name") or lp.get("default")
        line(want and want in lp["printers"], f"printer {want or '(no default)'} available",
             "Set [printer] name to one of: " + ", ".join(lp["printers"]) if lp["printers"] else "Add a printer in System Settings")
    print("All good." if ok else "Fix the ✗ items above, then run `dayonpaper run`.")
    return 0 if ok else 1


def _tool(name: str | None, raw: str) -> int:
    """Call an MCP tool without an MCP client, so the skill works before the server is set up."""
    import json
    import sys
    from .server import TOOLS
    if not name or name not in TOOLS:
        if name:
            print(f"No tool named {name!r}.", file=sys.stderr)
        print("Tools: " + ", ".join(TOOLS), file=sys.stderr if name else sys.stdout)
        return 2 if name else 0
    try:
        text = sys.stdin.read() if raw == "-" else Path(raw[1:]).read_text() if raw.startswith("@") else raw
        args = json.loads(text or "{}")
        if not isinstance(args, dict):
            raise ValueError("arguments must be a JSON object")
    except (OSError, ValueError) as e:
        print(f"Couldn't read the arguments: {e}", file=sys.stderr)
        return 2
    try:
        result = TOOLS[name](**args)
    except TypeError as e:
        print(f"Wrong arguments for {name}: {e}", file=sys.stderr)
        return 2
    if isinstance(result, list):  # show_newspaper: a note plus page images a terminal can't show
        result = "\n".join(x for x in result if isinstance(x, str))
    print(result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, indent=1))
    return 1 if isinstance(result, dict) and result.get("ok") is False else 0


def main(argv=None):
    ap = argparse.ArgumentParser(prog="dayonpaper", description="Your day on paper.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("init")
    sub.add_parser("doctor")
    sub.add_parser("calendar-auth")
    sub.add_parser("printers")
    md = sub.add_parser("mood", help="log how today felt: great, good, meh, tired, stressed")
    md.add_argument("feeling")
    r = sub.add_parser("run")
    r.add_argument("--demo", action="store_true", help="no model, no calendar")
    r.add_argument("--no-print", action="store_true")
    r.add_argument("--date", help="YYYY-MM-DD (default: today)")
    r.add_argument("--no-archive", action="store_true", help="don't keep a copy in the archive")
    ar = sub.add_parser("archive", help="list the papers kept on this computer")
    ar.add_argument("--year", type=int, help="only this year")
    s = sub.add_parser("schedule")
    s.add_argument("at", help="HH:MM, 24-hour")
    sub.add_parser("unschedule")
    sub.add_parser("mcp")
    t = sub.add_parser("tool", help="run one of the MCP server's tools from a terminal and print JSON")
    t.add_argument("name", nargs="?", help="tool name; leave out to list the tools")
    t.add_argument("args", nargs="?", default="{}",
                   help="the tool's arguments as a JSON object, @file.json to read them from a file, or - for stdin")
    a = ap.parse_args(argv)

    if a.cmd == "init":
        p = config_mod.init()
        print(f"Config at {p}. Edit it, then run `dayonpaper doctor`.")
        return 0
    if a.cmd == "mcp":
        from .server import mcp
        mcp.run("stdio")
        return 0
    if a.cmd == "tool":
        return _tool(a.name, a.args)
    if a.cmd == "mood":
        from .mood import log_mood, quote_for
        from datetime import timedelta
        try:
            m = log_mood(a.feeling)
        except ValueError as e:
            print(e)
            return 1
        print(f"Noted: today felt {m}. Tomorrow's paper opens with something for that.")
        return 0
    if a.cmd == "printers":
        from .printing import list_printers
        print(list_printers())
        return 0
    if a.cmd == "unschedule":
        from .schedule import ScheduleError, uninstall
        try:
            print(uninstall())
        except ScheduleError as e:
            print(e)
            return 1
        return 0

    if (a.cmd == "run" and a.demo or a.cmd == "archive") and not config_mod.CONFIG_PATH.exists():
        cfg = config_mod.Config(reader=None, city=None)
    else:
        cfg = config_mod.load()

    if a.cmd == "archive":
        from . import archive
        base = archive.root(cfg.out)
        kept = archive.days(base, a.year)
        print(f"{len(kept)} paper{'' if len(kept) == 1 else 's'} kept in {base}")
        for d in kept:
            print(f"  {d['date']}  {d['folder']}/{d['file']}" + (f"  · {d['lead']}" if d.get("lead") else ""))
        if not archive.enabled(cfg):
            print("Keeping new papers is off ([archive] enabled = false, or DAYONPAPER_ARCHIVE=off).")
        return 0

    if a.cmd == "doctor":
        return _doctor(cfg)
    if a.cmd == "calendar-auth":
        env = dict(os.environ, GOOGLE_OAUTH_CREDENTIALS=str(Path(cfg.calendar.get("credentials", "")).expanduser()))
        return subprocess.call(["npx", "-y", "@cocal/google-calendar-mcp", "auth"], env=env)
    if a.cmd == "schedule":
        from .schedule import ScheduleError, install
        try:
            msgs = install(a.at, cfg.out / "logs")
        except ScheduleError as e:
            print(e)
            return 1
        for m in msgs:
            print(m)
        return 0
    if a.cmd == "run":
        from .runner import run
        if a.demo:
            cfg.model = {"provider": "demo"}
            cfg.calendar = {**cfg.calendar, "enabled": False}
        result = run(cfg, day=date.fromisoformat(a.date) if a.date else None,
                     do_print=False if a.no_print else None,
                     keep=not (a.demo or a.no_archive))     # demo papers are samples, not your days
        return 0 if result.get("html_path") else 1
    return 1


if __name__ == "__main__":
    sys.exit(main())
