"""Python side of the standalone comparison: the `dayonpaper` command line (every subcommand), the
daily run (runner.py), the calendar (calendar_mcp.py), the model client (llm.py) and the writer.
Builds on core_py.py: the same cases, sandbox, httpx stand-in and fixed time, plus

    {"fn": "cli", "args": [["run", "--demo"], "stdin text"]}   the command line, with its output
    "platform": "darwin"                                       sys.platform for the case

and these stand-ins, so only pydantic and jinja2 are needed:

- the MCP SDK's client (ClientSession, stdio_client): a small one that really starts the calendar
  server the case names (a fake one, a script on the case's PATH) and speaks JSON-RPC to it over
  its stdin and stdout, as the SDK does. So the calendar is compared end to end against the same
  server program, not stubbed at the session layer. The real SDK's own errors (for a server that
  won't start or goes away) can't be checked here.
- the anthropic package: Anthropic().messages.create sends its request through the httpx
  stand-in, so it is recorded like any other (url https://api.anthropic.com/v1/messages, body),
  and tries 3 times on a connection error or a 408, 409, 429 or 5xx answer, as the SDK does.
- pypdf: PdfReader(path).pages counts the page objects in the file (the fake Chrome writes plain,
  uncompressed PDFs).

A run's log, a writer's log and the command line's stdout and stderr come back with the result.
For an exception the command line doesn't catch, stderr ends with the traceback's last line,
"Type: message", without the module path or the frames above it.
"""
import asyncio
import contextlib
import io
import json
import os
import re
import subprocess
import sys
import types
import webbrowser
from datetime import date, datetime
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import core_py as base  # noqa: E402  (the httpx, chess and MCP server stand-ins, the sandbox)

# ---- the MCP SDK's client ------------------------------------------------------------------------


class McpError(Exception):
    pass


class StdioServerParameters:
    def __init__(self, command, args=(), env=None, **kw):
        self.command, self.args, self.env = command, list(args), env


@contextlib.asynccontextmanager
async def stdio_client(params, errlog=None):
    proc = subprocess.Popen([params.command, *params.args], env=params.env, stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        yield proc, proc
    finally:
        with contextlib.suppress(OSError):
            proc.stdin.close()
        try:
            proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


class ClientSession:
    def __init__(self, read, write):
        self.proc = read

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    def _send(self, msg):
        with contextlib.suppress(OSError):
            self.proc.stdin.write((json.dumps(msg) + "\n").encode())
            self.proc.stdin.flush()

    def _request(self, id, method, params):
        self._send({"jsonrpc": "2.0", "id": id, "method": method, "params": params})
        while True:
            line = self.proc.stdout.readline()
            if not line:
                raise McpError("Connection closed")
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if isinstance(msg, dict) and msg.get("id") == id and "method" not in msg:
                if msg.get("error"):
                    raise McpError(str(msg["error"].get("message", "")))
                return msg.get("result") or {}

    async def initialize(self):
        self._request(1, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                        "clientInfo": {"name": "mcp", "version": "0.1.0"}})
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    async def call_tool(self, name, arguments=None, read_timeout_seconds=None):
        r = self._request(2, "tools/call", {"name": name, "arguments": arguments or {}})
        content = [SimpleNamespace(**c) if isinstance(c, dict) else c for c in r.get("content") or []]
        return SimpleNamespace(content=content, isError=r.get("isError", False))


base.mcp_pkg.ClientSession = ClientSession
mcp_client = types.ModuleType("mcp.client")
mcp_stdio = types.ModuleType("mcp.client.stdio")
mcp_stdio.StdioServerParameters, mcp_stdio.stdio_client = StdioServerParameters, stdio_client
sys.modules.update({"mcp.client": mcp_client, "mcp.client.stdio": mcp_stdio})

# ---- anthropic -----------------------------------------------------------------------------------

anthropic = types.ModuleType("anthropic")


class AnthropicError(Exception):
    pass


class APIError(AnthropicError):
    pass


class APIConnectionError(APIError):
    pass


class APIStatusError(APIError):
    pass


_STATUS = {400: "BadRequestError", 401: "AuthenticationError", 403: "PermissionDeniedError", 404: "NotFoundError",
           409: "ConflictError", 413: "RequestTooLargeError", 422: "UnprocessableEntityError", 429: "RateLimitError",
           529: "OverloadedError"}
_STATUS_ERRORS = {name: type(name, (APIStatusError,), {}) for name in [*_STATUS.values(), "InternalServerError"]}


class _Messages:
    def __init__(self, key):
        self.key = key

    def create(self, **body):
        url = "https://api.anthropic.com/v1/messages"
        for attempt in range(3):
            try:
                r = base._post(url, json=body, timeout=600)
            except base.HTTPError:
                if attempt < 2:
                    continue
                raise APIConnectionError("Connection error.")
            if 200 <= r.status_code < 300:
                msg = json.loads(r.text)
                return SimpleNamespace(content=[SimpleNamespace(**b) for b in msg.get("content") or []])
            if r.status_code in (408, 409, 429) or r.status_code >= 500:
                if attempt < 2:
                    continue
            name = _STATUS.get(r.status_code) or ("InternalServerError" if r.status_code >= 500 else None)
            cls = _STATUS_ERRORS[name] if name else APIStatusError
            text = r.text.strip()
            try:
                shown = json.loads(text)
            except ValueError:
                raise cls(text or f"Error code: {r.status_code}")
            raise cls(f"Error code: {r.status_code} - {shown!r}")


class Anthropic:
    def __init__(self, api_key=None):
        api_key = api_key if api_key is not None else os.environ.get("ANTHROPIC_API_KEY")
        if api_key is None:
            raise AnthropicError("The api_key client option must be set either by passing api_key to the client or by "
                                 "setting the ANTHROPIC_API_KEY environment variable")
        self.messages = _Messages(api_key)


anthropic.Anthropic, anthropic.AnthropicError = Anthropic, AnthropicError
sys.modules["anthropic"] = anthropic

# ---- pypdf ---------------------------------------------------------------------------------------

pypdf = types.ModuleType("pypdf")


class PdfReader:
    def __init__(self, path):
        data = Path(path).read_bytes()
        self.pages = re.findall(rb"/Type\s*/Page(?![A-Za-z])", data)


pypdf.PdfReader = PdfReader
sys.modules["pypdf"] = pypdf

# The TypeScript port is released on its own version (ts/package.json) while the Python package
# keeps its own; the cases compare behaviour, so the Python side reports the same version number.
import dayonpaper  # noqa: E402

dayonpaper.__version__ = json.loads((Path(__file__).resolve().parent.parent / "package.json").read_text("utf-8"))["version"]
from dayonpaper import calendar_mcp, cli, config, llm, mood, runner, schedule, writer  # noqa: E402

# ---- the fixed time ------------------------------------------------------------------------------


class _Now(datetime):
    @classmethod
    def now(cls, tz=None):
        return base.NOW.astimezone(tz) if tz else base.NOW.replace(tzinfo=None)


runner.datetime = _Now
mood.date = base._FixedDate

# ---- each case -----------------------------------------------------------------------------------


def _hook(case, t):
    """mood.json's path is read at import (a default argument), so point it into the sandbox; set
    sys.platform; forget the browsers webbrowser found for an earlier case."""
    log = config.HOME / "mood.json"
    saved = (mood.LOG, mood.log_mood.__defaults__, mood.logged.__defaults__, mood.yesterday.__defaults__, sys.platform)
    mood.LOG = log
    mood.log_mood.__defaults__ = (None, log)
    mood.logged.__defaults__ = (log,)
    mood.yesterday.__defaults__ = (log,)
    if case.get("platform"):
        sys.platform = case["platform"]
    webbrowser._tryorder, webbrowser._browsers = None, {}
    os.environ["COLUMNS"] = "80"

    def undo():
        mood.LOG, mood.log_mood.__defaults__, mood.logged.__defaults__, mood.yesterday.__defaults__, sys.platform = saved
    return undo


base.HOOKS.append(_hook)


def _last_line(e):
    return f"{type(e).__name__}: {e}"


def _cli(argv, stdin=""):
    out, err = io.StringIO(), io.StringIO()
    old_in = sys.stdin
    sys.stdin = io.StringIO(stdin)
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                code = cli.main(argv)
            except SystemExit as e:
                code = e.code if isinstance(e.code, int) else 0 if e.code is None else 1
            except Exception as e:
                print(_last_line(e), file=sys.stderr)
                code = 1
    finally:
        sys.stdin = old_in
    return {"code": code, "out": out.getvalue(), "err": err.getvalue()}


def _logged(f):
    """Call f with log= collecting the lines; {"value", "log"}."""
    def call(*args):
        lines = []
        try:
            value = f(*args, log=lines.append)
        except Exception as e:
            return {"error": _last_line(e), "log": lines}
        return {"value": value.model_dump(mode="json", by_alias=True) if hasattr(value, "model_dump") else value, "log": lines}
    return call


def _run(kwargs):
    """runner.run with config.toml's settings and the case's keyword arguments."""
    cfg = config.load() if config.CONFIG_PATH.exists() else config.Config(reader=None, city=None)
    for k, v in (kwargs.pop("set", None) or {}).items():
        setattr(cfg, k, v)
    if kwargs.get("day"):
        kwargs["day"] = date.fromisoformat(kwargs["day"])
    if kwargs.get("mood_log"):
        kwargs["mood_log"] = Path(kwargs["mood_log"])
    lines = []
    try:
        result = runner.run(cfg, log=lines.append, **kwargs)
    except Exception as e:
        return {"error": _last_line(e), "log": lines}
    return {"value": result, "log": lines}


def _list_events(cal, day, tz, days=1, calendars=None):
    return calendar_mcp.list_events(cal, date.fromisoformat(day), tz, days, calendars)


def _build_schedule(events, tz, skip, max_important=3, day=None):
    return calendar_mcp.build_schedule(events, tz, skip, max_important, date.fromisoformat(day) if day else None)


base.CALLS.update({
    "cli": _cli,
    "runner.run": _run,
    "calendar.list_events": _list_events,
    "calendar.build_schedule": _build_schedule,
    "llm.complete_json": llm.complete_json,
    "llm._extract_json": llm._extract_json,
    "llm.label": llm.label,
    "writer.write_news": lambda cfg, h, i, city, tone="fun": _logged(writer.write_news)(cfg, h, i, city, tone),
    "writer.write_notes": lambda cfg, s: _logged(writer.write_notes)(cfg, s),
    "writer.write_gifts": lambda cfg, o: _logged(writer.write_gifts)(cfg, o),
    "writer.assemble": lambda cfg, d: _logged(writer.assemble)(cfg, d),
    "writer.write_poem": lambda cfg, day, kind, ctx: writer.write_poem(cfg, date.fromisoformat(day), kind, ctx),
})

if __name__ == "__main__":
    print(json.dumps([base.run(c) for c in json.load(sys.stdin)], ensure_ascii=False, allow_nan=False))
