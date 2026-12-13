"""Python side of the computer-side comparison (config, archive, sources, quotes, schedule,
printing, deliver, the MCP server's tools and `dayonpaper tool`). Reads a JSON list of cases on
stdin and prints one result for each:

    {"fn": "config.set_values", "args": [...],          the call
     "files": {"home/.dayonpaper/config.toml": "..."},  files to write first, under a fresh folder
     "env": {"DAYONPAPER_TICKERS": "AAPL"},             environment to set (null removes)
     "bin": {"lp": "#!/bin/sh\n..."},                   programs on PATH (nothing else is)
     "http": {"https://host/path": {...}}}              canned answers, by URL without its query

Each case runs in its own temporary folder, written "<T>" in arguments and results: HOME is
<T>/home, DAYONPAPER_OUT is <T>/out and PATH is <T>/bin. A result is {"ok": value} or
{"error": "<exception type>", "msg": "<str(exception)>"}, plus "files" (every file left under
<T>, as text) and "requests" (the HTTP calls made, sorted by URL).

Only the standard library, pydantic and jinja2 are needed. httpx, python-chess and the MCP SDK
are replaced below by small stand-ins with only the names dayonpaper uses; the httpx one builds
query strings and HTTPStatusError messages the way httpx 0.28 does. Nothing here touches the
network. The time is fixed at 2026-12-13 12:00 UTC (archive.datetime and date.today()).

Run from the repo root so `dayonpaper` imports (or with PYTHONPATH pointing at another copy).
"""
import contextlib
import dataclasses
import io
import json
import math
import os
import shutil
import sys
import tempfile
import types
from datetime import date, datetime, timezone
from http import HTTPStatus
from pathlib import Path
from urllib.parse import quote, urlencode, urlsplit

NOW = datetime(2026, 12, 13, 12, 0, 0, tzinfo=timezone.utc)

# ---- httpx --------------------------------------------------------------------------------------

CANNED: dict = {}
REQUESTS: list = []

httpx = types.ModuleType("httpx")


class HTTPError(Exception):
    pass


class HTTPStatusError(HTTPError):
    pass


class ConnectError(HTTPError):
    pass


class ReadTimeout(HTTPError):
    pass


class URL:
    def __init__(self, url):
        self._url = url

    @property
    def host(self):
        return urlsplit(self._url).hostname or ""

    def __str__(self):
        return self._url


def _prim(v):
    return "true" if v is True else "false" if v is False else "" if v is None else str(v)


def _full_url(url, params):
    parts = urlsplit(url)
    path = quote(parts.path, safe="/!$&'()*+,;=:@~%")  # httpx's path quoting
    query = parts.query
    if params:
        query = urlencode([(k, _prim(v)) for k, v in params.items()])
    return f"{parts.scheme}://{parts.netloc}{path}" + (f"?{query}" if query else "")


class Response:
    def __init__(self, url, status, text):
        self.url, self.status_code, self.text = url, status, text
        try:
            self.reason_phrase = HTTPStatus(status).phrase
        except ValueError:  # a status Python doesn't name, such as 529
            self.reason_phrase = ""

    def json(self):
        return json.loads(self.text)

    def raise_for_status(self):
        if 200 <= self.status_code < 300:
            return self
        kind = {1: "Informational response", 3: "Redirect response", 4: "Client error", 5: "Server error"}[self.status_code // 100]
        raise HTTPStatusError(f"{kind} '{self.status_code} {self.reason_phrase}' for url '{self.url}'\n"
                              f"For more information check: https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/{self.status_code}")


def _canned(full):
    """The canned answer for a URL: one for every call, or a list used one call at a time."""
    canned = CANNED.get(full.split("?")[0])
    if isinstance(canned, list):
        return canned.pop(0) if canned else None
    return canned


def _get(url, params=None, headers=None, timeout=5.0, follow_redirects=False):
    full = _full_url(url, params)
    REQUESTS.append({"url": full, "ua": (headers or {}).get("User-Agent"), "timeout": timeout, "follow": follow_redirects})
    return _answer(full)


def _post(url, json=None, headers=None, timeout=5.0, follow_redirects=False):
    """httpx.post(url, json=...): recorded with its body (as JSON) and answered like a GET."""
    full = _full_url(url, None)
    REQUESTS.append({"url": full, "ua": (headers or {}).get("User-Agent"), "timeout": timeout, "follow": follow_redirects,
                     "method": "POST", "body": json})
    return _answer(full)


def _answer(full):
    canned = _canned(full)
    if canned is None:
        raise ConnectError("[Errno -2] Name or service not known")
    if "raise" in canned:
        raise {"ConnectError": ConnectError, "ReadTimeout": ReadTimeout}[canned["raise"]](canned.get("msg", "timed out"))
    return Response(full, canned.get("status", 200), canned.get("body", ""))


class Client:
    def __init__(self, headers=None, timeout=5.0, follow_redirects=False):
        self.headers, self.timeout, self.follow = headers, timeout, follow_redirects

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def get(self, url, params=None):
        return _get(url, params, self.headers, self.timeout, self.follow)


httpx.URL, httpx.Client, httpx.Response = URL, Client, Response
httpx.HTTPError, httpx.HTTPStatusError, httpx.ConnectError, httpx.ReadTimeout = HTTPError, HTTPStatusError, ConnectError, ReadTimeout
httpx.get = lambda url, params=None, headers=None, timeout=5.0, follow_redirects=False: _get(url, params, headers, timeout, follow_redirects)
httpx.post = _post
sys.modules["httpx"] = httpx

# ---- python-chess (as in logic_py.py) and the MCP SDK --------------------------------------------

chess = types.ModuleType("chess")
chess.WHITE, chess.BLACK = True, False


class _Board:
    def __init__(self, fen=None):
        self._fen = fen
        self.turn = fen.split()[1] == "w"

    def fen(self):
        return self._fen


chess.Board = _Board
chess_svg = types.ModuleType("chess.svg")
chess_svg.board = lambda board, **kw: "<svg/>"
chess.svg = chess_svg
sys.modules["chess"], sys.modules["chess.svg"] = chess, chess_svg


class _MCPServer:
    def __init__(self, name=None, instructions=None, **kw):
        self.name, self.instructions = name, instructions

    def tool(self, *a, **kw):
        return lambda f: f


class _Image:
    def __init__(self, data=None, format=None):
        self.data, self.format = data, format


mcp_pkg = types.ModuleType("mcp")
mcp_server = types.ModuleType("mcp.server")
mcp_mcpserver = types.ModuleType("mcp.server.mcpserver")
mcp_mcpserver.MCPServer, mcp_mcpserver.Image = _MCPServer, _Image
sys.modules.update({"mcp": mcp_pkg, "mcp.server": mcp_server, "mcp.server.mcpserver": mcp_mcpserver})

import email.utils  # noqa: E402
import html  # noqa: E402
import inspect  # noqa: E402
import plistlib  # noqa: E402

# The TypeScript port is released on its own version (ts/package.json) while the Python package
# keeps its own; the cases compare behaviour, so the Python side reports the same version number.
import dayonpaper  # noqa: E402

dayonpaper.__version__ = json.loads((Path(__file__).resolve().parent.parent / "package.json").read_text("utf-8"))["version"]
from dayonpaper import archive, cli, config, deliver, printing, quotes, schedule, server, sources  # noqa: E402

# ---- the fixed time ------------------------------------------------------------------------------


class _FixedDatetime(datetime):
    @classmethod
    def now(cls, tz=None):
        return NOW if tz else NOW.replace(tzinfo=None)


class _FixedDate(date):
    @classmethod
    def today(cls):
        return NOW.date()


archive.datetime = _FixedDatetime
sys.modules["datetime"].date = _FixedDate  # for `from datetime import date` inside functions

# ---- calls ---------------------------------------------------------------------------------------


def _cfg(sections):
    """A stand-in config object: the attributes archive.enabled and deliver.method read."""
    return None if sections is None else types.SimpleNamespace(**sections)


def _plist(hour, minute, log_dir, exe, which, env):
    """plist_dict with sys.executable, shutil.which and the environment as given."""
    old_exe, old_which = sys.executable, schedule.shutil.which
    sys.executable = exe
    schedule.shutil.which = lambda n: which.get(n)
    saved = {k: os.environ.get(k) for k in schedule.PASS_ENV}
    for k in schedule.PASS_ENV:
        if env.get(k) is None:
            os.environ.pop(k, None)
        else:
            os.environ[k] = env[k]
    try:
        return schedule.plist_dict(hour, minute, Path(log_dir))
    finally:
        sys.executable, schedule.shutil.which = old_exe, old_which
        for k, v in saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


def _tool(name, raw):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = cli._tool(name, raw)
    return {"code": code, "out": out.getvalue(), "err": err.getvalue()}


def _signature(name):
    params = []
    for p in inspect.signature(server.TOOLS[name]).parameters.values():
        params.append({"name": p.name} if p.default is inspect.Parameter.empty else {"name": p.name, "default": p.default})
    return params


def _server(name):
    return lambda kwargs: server.TOOLS[name](**kwargs)


CALLS = {
    "config.TEMPLATE": lambda: config.TEMPLATE,
    "config.set_values": config.set_values,
    "config.save_settings": config.save_settings,
    "config.save_profile": config.save_profile,
    "config.load": lambda: config.load(),
    "config.init": lambda force=False: config.init(force=force),
    "archive.enabled": lambda sections: archive.enabled(_cfg(sections)),
    "archive.save": lambda e, r, m="", out=None: archive.save(e, r, m, out),
    "archive.rebuild_index": archive.rebuild_index,
    "archive.days": archive.days,
    "archive.load": archive.load,
    "date.fromisoformat": lambda s: date.fromisoformat(s).isoformat(),
    "email.parsedate_tz": email.utils._parsedate_tz,
    "email.parsedate_to_datetime": lambda s: email.utils.parsedate_to_datetime(s).isoformat(),
    "html.unescape": html.unescape,
    "html.entities": lambda: __import__("html.entities").entities.html5,
    "sources.google_news": sources.google_news,
    "sources.build_feeds": sources.build_feeds,
    "sources.parse_feed": sources.parse_feed,
    "sources._source_name": sources._source_name,
    "sources.get_headlines": sources.get_headlines,
    "sources.format_weather": sources.format_weather,
    "sources.gear": sources.gear,
    "sources.forecast": sources.forecast,
    "sources.get_weather": sources.get_weather,
    "sources.geocode": sources.geocode,
    "quotes.get_quotes": quotes.get_quotes,
    "schedule.parse_time": schedule.parse_time,
    "schedule.plist_dict": _plist,
    "plistlib.dumps": lambda d: plistlib.dumps(d).decode("utf-8"),
    "printing.list_printers": printing.list_printers,
    "printing.build_command": printing.build_command,
    "printing.print_pdf": printing.print_pdf,
    "deliver.method": lambda sections: deliver.method(_cfg(sections)),
    "deliver.explain_print_error": deliver.explain_print_error,
    "server.instructions": lambda: server.mcp.instructions,
    "server.tools": lambda: list(server.TOOLS),
    "server.description": lambda name: inspect.getdoc(server.TOOLS[name]),
    "server.signature": _signature,
    "cli.tool": _tool,
    **{f"server.{name}": _server(name) for name in server.TOOLS},
}

# ---- running a case ------------------------------------------------------------------------------

CLEARED = ("DAYONPAPER_CHROME", "DAYONPAPER_ARCHIVE", "DAYONPAPER_TICKERS", "DAYONPAPER_CHROME_NO_SANDBOX",
           "ANTHROPIC_API_KEY", "DAYONPAPER_OUT", "XDG_CONFIG_HOME", "GOOGLE_CALENDAR_MCP_TOKEN_PATH",
           "GOOGLE_OAUTH_CREDENTIALS", "ENABLED_TOOLS", "BROWSER", "DISPLAY", "WAYLAND_DISPLAY")
HOOKS: list = []  # (case, t) -> undo, for the comparisons that build on this one (standalone_py.py)


def plain(v):
    if isinstance(v, float):
        if not math.isfinite(v):
            return {"nonfinite": repr(v)}
        if v == 0 and math.copysign(1, v) < 0:
            return {"negzero": True}
        return v
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    if isinstance(v, Path):
        return str(v)
    if dataclasses.is_dataclass(v):
        return plain(dataclasses.asdict(v))
    if isinstance(v, dict):
        return {str(k): plain(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [plain(x) for x in v]
    return v


def unplain(v, t):
    """Inputs: "<T>" in text is the case's folder, {"float": x} a Python float, and the
    spelling of inf, nan and -0.0 that plain() uses."""
    if isinstance(v, str):
        return v.replace("<T>", t)
    if isinstance(v, dict):
        if set(v) == {"float"}:
            return float(v["float"])
        if set(v) == {"nonfinite"}:
            return float(v["nonfinite"])
        if set(v) == {"negzero"}:
            return -0.0
        return {unplain(k, t): unplain(x, t) for k, x in v.items()}
    if isinstance(v, list):
        return [unplain(x, t) for x in v]
    return v


def snapshot(t):
    files = {}
    for dirpath, dirnames, filenames in os.walk(t):
        dirnames.sort()
        if os.path.relpath(dirpath, t).split(os.sep)[0] == "bin":
            continue
        for name in sorted(filenames):
            p = os.path.join(dirpath, name)
            rel = os.path.relpath(p, t).replace(os.sep, "/")
            with open(p, "rb") as fh:
                files[rel] = fh.read().decode("utf-8", errors="replace")
    return files


def run(case):
    t = os.path.realpath(tempfile.mkdtemp(prefix="dop-core-py-"))
    saved = dict(os.environ)
    try:
        home = Path(t) / "home"
        home.mkdir()
        (Path(t) / "bin").mkdir()
        for k in CLEARED:
            os.environ.pop(k, None)
        os.environ.update(HOME=str(home), PATH=str(Path(t) / "bin"), DAYONPAPER_OUT=str(Path(t) / "out"),
                          DAYONPAPER_PDF_ENGINE="chrome")  # the port knows only Chrome
        for k, v in (case.get("env") or {}).items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = unplain(v, t)
        config.HOME = home / ".dayonpaper"
        config.CONFIG_PATH = config.HOME / "config.toml"
        schedule.PLIST = home / "Library" / "LaunchAgents" / f"{schedule.LABEL}.plist"
        for rel, text in (case.get("files") or {}).items():
            p = Path(t) / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(unplain(text, t), encoding="utf-8")
        for name, text in (case.get("bin") or {}).items():
            p = Path(t) / "bin" / name
            p.write_text(unplain(text, t))
            p.chmod(0o755)
        CANNED.clear()
        CANNED.update(json.loads(json.dumps(case.get("http") or {})))  # lists are used up, so copy them
        REQUESTS.clear()
        undo = [hook(case, t) for hook in HOOKS]
        try:
            out = {"ok": plain(CALLS[case["fn"]](*unplain(case.get("args", []), t)))}
        except Exception as err:
            out = {"error": type(err).__name__, "msg": str(err)}
        finally:
            for u in reversed(undo):
                if u:
                    u()
        out["files"] = snapshot(t)
        out["requests"] = sorted(REQUESTS, key=lambda r: r["url"])
        return json.loads(json.dumps(out, ensure_ascii=False, allow_nan=False).replace(t, "<T>"))
    finally:
        os.environ.clear()
        os.environ.update(saved)
        shutil.rmtree(t, ignore_errors=True)


if __name__ == "__main__":
    print(json.dumps([run(c) for c in json.load(sys.stdin)], ensure_ascii=False, allow_nan=False))
