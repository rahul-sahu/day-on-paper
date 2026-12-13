// Inputs for the standalone comparison (test/standalone.parity.test.ts): the `dayonpaper` command
// line with every subcommand, the daily run, the calendar, the model client and the writer, each in
// a sandbox (see parity/core_env.ts) with the same files, canned HTTP answers and programs on PATH.
//
// The programs are fakes that write what they were asked into <T>/state, which is compared too:
// - npx: a calendar MCP server (Node). It answers initialize and tools/call over stdin and stdout,
//   as @cocal/google-calendar-mcp does, with the answers in state/calendar.json (one per call,
//   the last repeated), and logs each call's tool, arguments and environment. `npx ... auth`
//   logs the sign-in and exits with the code in calendar.json.
// - chromium: a headless Chrome that writes a small real PDF with the number of pages in
//   state/pages.json (one per run, the last repeated; 0 fails), so the run's "trim until it fits
//   on two pages" loop can be followed.
// - lp, lpstat, launchctl, xdg-open: shell scripts that log their arguments.
import type { Canned, CoreCase } from "./core_env.js";
import { FEEDS } from "./core_cases.js";

const CFG = "home/.dayonpaper/config.toml";
const MOOD = "home/.dayonpaper/mood.json";
const NODE = process.execPath;
const OLLAMA = "http://localhost:11434/api/chat";
const CLAUDE = "https://api.anthropic.com/v1/messages";
const METEO = "https://api.open-meteo.com/v1/forecast";
const GEO = "https://geocoding-api.open-meteo.com/v1/search";
const TAGS = "http://localhost:11434/api/tags";

// ---- the fake programs -----------------------------------------------------------------------------

const CALENDAR = `#!${NODE}
const fs = require("fs"), path = require("path");
const S = path.join(__dirname, "..", "state");
fs.mkdirSync(S, { recursive: true });
const cfg = JSON.parse(fs.readFileSync(path.join(S, "calendar.json"), "utf8"));
const argv = process.argv.slice(2);
const note = (o) => fs.appendFileSync(path.join(S, "calendar.log"), JSON.stringify(o) + "\\n");
if (argv.includes("auth")) {
  note({ auth: argv, credentials: process.env.GOOGLE_OAUTH_CREDENTIALS ?? null });
  process.exit(cfg.auth ?? 0);
}
if (cfg.startup === "exit") process.exit(1);
let n = 0;
try { n = Number(fs.readFileSync(path.join(S, "calendar.count"), "utf8")); } catch {}
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => {
  buf += c;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) handle(JSON.parse(line)); }
});
process.stdin.on("end", () => process.exit(0));
function handle(m) {
  if (m.method === "initialize") {
    if (cfg.noise) process.stdout.write("Google Calendar MCP server starting\\n");
    send({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake-calendar", version: "1.0.0" } } });
    return;
  }
  if (m.method !== "tools/call") return;
  fs.writeFileSync(path.join(S, "calendar.count"), String(n + 1));
  note({ argv, credentials: process.env.GOOGLE_OAUTH_CREDENTIALS ?? null, tools: process.env.ENABLED_TOOLS ?? null, name: m.params.name, arguments: m.params.arguments });
  const a = cfg.answers[Math.min(n, cfg.answers.length - 1)];
  if (a.close) process.exit(0);
  if (a.error) { send({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: a.error } }); return; }
  const text = typeof a.text === "string" ? a.text : JSON.stringify(a.text);
  send({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text }], isError: !!a.isError } });
}
`;

const CHROME = `#!${NODE}
const fs = require("fs"), path = require("path");
const S = path.join(__dirname, "..", "state");
fs.mkdirSync(S, { recursive: true });
const out = process.argv.find((a) => a.startsWith("--print-to-pdf=")).slice("--print-to-pdf=".length);
let pages = [2];
try { pages = JSON.parse(fs.readFileSync(path.join(S, "pages.json"), "utf8")); } catch {}
let n = 0;
try { n = Number(fs.readFileSync(path.join(S, "chrome.count"), "utf8")); } catch {}
fs.writeFileSync(path.join(S, "chrome.count"), String(n + 1));
const k = pages[Math.min(n, pages.length - 1)];
if (!k) { process.stderr.write("[1213/070000.000:ERROR:headless_shell.cc] print failed"); process.exit(1); }
const objs = ["<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [" + Array.from({ length: k }, (_, i) => (i + 3) + " 0 R").join(" ") + "] /Count " + k + " >>",
  ...Array.from({ length: k }, () => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>")];
let s = "%PDF-1.4\\n";
const offs = [];
objs.forEach((o, i) => { offs.push(Buffer.byteLength(s)); s += (i + 1) + " 0 obj\\n" + o + "\\nendobj\\n"; });
const x = Buffer.byteLength(s);
s += "xref\\n0 " + (objs.length + 1) + "\\n0000000000 65535 f \\n" + offs.map((o) => String(o).padStart(10, "0") + " 00000 n \\n").join("") +
  "trailer\\n<< /Size " + (objs.length + 1) + " /Root 1 0 R >>\\nstartxref\\n" + x + "\\n%%EOF\\n";
fs.writeFileSync(out, s);
`;

const logArgs = (name: string) => `#!/bin/sh\nprintf '%s\\n' "$*" >> "<T>/state/${name}.log"\n`;
const XDG_OPEN = logArgs("opened");
const LPSTAT = "#!/bin/sh\nprintf 'printer Office is idle.\\nprinter Home_Laser disabled\\nsystem default destination: Office\\n'\n";
const LPSTAT_NONE = "#!/bin/sh\nexit 0\n";
const LP_OK = logArgs("lp") + "echo 'request id is Office-42 (1 file(s))'\n";
const LP_FAIL = logArgs("lp") + "echo 'lp: The printer or class does not exist.' >&2\nexit 1\n";
const LAUNCHCTL = logArgs("launchctl");
const LAUNCHCTL_FAIL = logArgs("launchctl") + "if [ \"$1\" = bootstrap ]; then echo 'Bootstrap failed: 5: Input/output error' >&2; exit 5; fi\n";

const STATE = { "state/.keep": "" };

// ---- config files ----------------------------------------------------------------------------------

const READER = `reader = "Ada"
city = "Seattle, WA"
timezone = "America/Los_Angeles"

[news]
interests = ["jazz", "chess"]
`;

const ollama = (extra = "") => `reader = "Ada"
city = "Seattle, WA"

[model]
provider = "ollama"
name = "gemma4:e4b"
${extra}
[news]
interests = ["jazz"]
tone = "serious"
`;

const CAL_CFG = `reader = "Ada"
timezone = "America/New_York"

[calendar]
enabled = true
credentials = "~/.config/dop//gcp-oauth.keys.json"
contact_birthdays = true
skip_keywords = ["focus", "lunch"]
`;

// ---- canned answers --------------------------------------------------------------------------------

const BBC = "https://feeds.bbci.co.uk/news/world/rss.xml";
const allFeedsDown: Record<string, Canned> = {};
const someNews: Record<string, Canned> = { [BBC]: { body: FEEDS.bbc! } };

/** Ollama's answer with `content` as the model's message. */
const said = (content: unknown): Canned => ({ body: JSON.stringify({ message: { role: "assistant", content: typeof content === "string" ? content : JSON.stringify(content) } }) });
const claudeSaid = (text: string, extra: unknown[] = []): Canned => ({ body: JSON.stringify({ id: "msg_1", type: "message", role: "assistant",
  content: [...extra, { type: "text", text }], stop_reason: "end_turn" }) });

const bite = (headline: string, summary = "A short summary of the story.", source = "BBC", topic = "World") => ({ headline, summary, source, topic });
const NEWS = {
  lead_note: "Talks resume in Geneva as diplomats meet again.",
  news_world: [bite("Talks resume in Geneva"), bite("Storm hits coast", "Winds of 100 mph hit the coast.", "BBC", "Weather")],
  news_local: [bite("Seattle opens new jazz club", "The club opens Friday.", "Seattle Times", "jazz")],
  puzzle_words: ["GENEVA", "STORM", "COAST", "JAZZ", "DIPLOMAT"],
};
const LONG_NEWS = { ...NEWS, news_world: Array.from({ length: 9 }, (_, i) => bite(`Story number ${i} with a headline that keeps going on and on and on`,
  "word ".repeat(50).trim())) };
const POEM = { title: "Morning coffee, Seattle style", lines: ["Rain taps the window", "Coffee hums and jazz begins", "Ada laces up her shoes"] };

const ev = (id: string, summary: string, start: string, end: string, more: Record<string, unknown> = {}) =>
  ({ id, summary, start: { dateTime: start }, end: { dateTime: end }, ...more });
const EVENTS = [
  ev("e1", "Quarterly review", "2026-12-13T10:00:00-05:00", "2026-12-13T11:00:00-05:00", {
    description: "Agenda: numbers for Q4", attendees: [{ email: "ada@acme.com", self: true }, { email: "bob@acme.com", displayName: "Bob" },
      { email: "cy@partner.io" }, { email: "room@resource.calendar.google.com", resource: true }] }),
  ev("e2", "Lunch", "2026-12-13T12:00:00-05:00", "2026-12-13T13:00:00-05:00", { attendees: [{ email: "dee@acme.com" }] }),
  ev("e3", "Standup", "2026-12-13T09:00:00-05:00", "2026-12-13T09:15:00-05:00", { recurringEventId: "r1",
    attendees: [{ email: "ada@acme.com", self: true }, { email: "eve@acme.com" }, { email: "fay@acme.com" }] }),
  ev("e4", "Late night deploy", "2026-12-13T23:30:00-05:00", "2026-12-14T01:00:00-05:00", { attendees: [{ email: "gus@acme.com" }] }),
  ev("e5", "Declined thing", "2026-12-13T14:00:00-05:00", "2026-12-13T15:00:00-05:00", { attendees: [{ email: "ada@acme.com", self: true, responseStatus: "declined" }] }),
  ev("e6", "Overnight from yesterday", "2026-12-12T22:00:00Z", "2026-12-13T06:00:00Z"),
  { id: "e7", summary: "Holiday party", start: { date: "2026-12-13" }, end: { date: "2026-12-14" } },
  ev("e8", "Cancelled sync", "2026-12-13T16:00:00-05:00", "2026-12-13T16:30:00-05:00", { status: "cancelled" }),
  ev("e9", "  ", "2026-12-13T17:00:00Z", "", { description: "x" }),
];
const BIRTHDAYS = [
  { id: "b1", summary: "Grace Hopper's birthday", eventType: "birthday", start: { date: "2026-12-15" }, end: { date: "2026-12-16" } },
  { id: "b2", summary: "Alan birthday", start: { date: "2026-12-20" }, end: { date: "2026-12-21" } },
];
const YESTERDAY = Array.from({ length: 8 }, (_, i) => ev(`y${i}`, `Meeting ${i}`, `2026-12-12T${String(8 + i).padStart(2, "0")}:00:00-05:00`,
  `2026-12-12T${String(8 + i).padStart(2, "0")}:55:00-05:00`, { attendees: [{ email: "x@acme.com" }] }));

const calendar = (answers: unknown[], more: Record<string, unknown> = {}) => ({ "state/calendar.json": JSON.stringify({ answers, ...more }) });
const events = (list: unknown[]) => ({ text: { kind: "calendar#events", events: list } });

const METEO_OK = { body: JSON.stringify({ daily: { weather_code: [61], temperature_2m_max: [48.2], temperature_2m_min: [39.9],
  precipitation_probability_max: [80], uv_index_max: [1.5] } }) };

// ---- the command line ------------------------------------------------------------------------------

const cli = (argv: string[], more: Partial<CoreCase> & { stdin?: string } = {}): CoreCase => {
  const { stdin, ...rest } = more;
  return { fn: "cli", args: [argv, stdin ?? ""], ...rest };
};

function cliCases(): CoreCase[] {
  const out: CoreCase[] = [];
  // the words: help, usage errors and argparse's leniencies
  for (const argv of [[], ["-h"], ["--help"], ["--he"], ["--help=1"], ["-hx"], ["bogus"], ["Run"], ["-x"], ["--x", "run"], ["-h", "run"],
    ["start", "-h"], ["setup", "--help"], ["init", "-h"], ["doctor", "-h"], ["calendar-auth", "-h"], ["printers", "-h"], ["mood", "-h"],
    ["run", "-h"], ["archive", "-h"], ["schedule", "-h"], ["unschedule", "-h"], ["mcp", "-h"], ["tool", "-h"],
    ["run", "--no"], ["run", "--dat"], ["run", "--date"], ["run", "--date", "--demo"], ["run", "--demo=1"], ["run", "-d"], ["run", "x"],
    ["mood"], ["mood", "a", "b"], ["schedule"], ["schedule", "1", "2"], ["archive", "--year"], ["archive", "--year", "x"],
    ["archive", "--year", "2.5"], ["archive", "--year=", "1"], ["archive", "--yea", "x"], ["start", "--no-open=1"], ["start", "--no"],
    ["init", "extra"], ["tool", "a", "b", "c"], ["mcp", "--http"], ["printers", "--x=1"], ["run", "--", "x"], ["mood", "--", "-5"],
    ["run", "-h", "--bogus"], ["run", "--bogus", "-h"], ["x", "-h"], ["--", "-h"], ["mood", "--", "--", "x"], ["tool", "a", "--", "b"],
    ["tool", "--"], ["tool", "--", "a", "b"], ["schedule", "--", "--"], ["run", "--"], ["mood", "x", "--"], ["mood", "--"], ["run", "--", "--"]]) {
    out.push(cli(argv));
  }

  // init, mood, printers, unschedule
  out.push(cli(["init"]), cli(["init"], { files: { [CFG]: "reader = 'kept'\n" } }));
  for (const feeling of ["tired", "  GREAT ", "sad", "", "Stressed\n"]) out.push(cli(["mood", feeling]));
  out.push(cli(["mood", "meh"], { files: { [MOOD]: '{\n "2026-12-12": "good",\n "2026-12-13": "great",\n "1999-01-01": "tired"\n}' } }));
  out.push(cli(["mood", "meh"], { files: { [MOOD]: "not json" } }));
  out.push(cli(["printers"]), cli(["printers"], { bin: { lpstat: LPSTAT } }), cli(["printers"], { bin: { lpstat: LPSTAT_NONE } }));
  out.push(cli(["unschedule"]), cli(["unschedule"], { bin: { launchctl: LAUNCHCTL }, files: STATE }));
  out.push(cli(["unschedule"], { platform: "darwin", bin: { launchctl: LAUNCHCTL }, files: { ...STATE, "home/Library/LaunchAgents/com.dayonpaper.daily.plist": "<plist/>" } }));
  out.push(cli(["unschedule"], { platform: "darwin", files: STATE }));

  // schedule: launchd on a Mac, the crontab hint elsewhere
  for (const at of ["07:00", "6:05", "00:03", "24:00", "7", "", " 07:30 ", "٠٧:٣٠"]) {
    out.push(cli(["schedule", at], { files: { ...STATE, [CFG]: READER } }));
    out.push(cli(["schedule", at], { platform: "darwin", bin: { launchctl: LAUNCHCTL }, files: { ...STATE, [CFG]: READER } }));
  }
  out.push(cli(["schedule", "07:00"], { platform: "darwin", bin: { launchctl: LAUNCHCTL_FAIL, npx: CALENDAR }, files: { ...STATE, [CFG]: READER },
    env: { ANTHROPIC_API_KEY: "sk-test" } }));
  out.push(cli(["schedule", "07:00"], { platform: "darwin", bin: { launchctl: LAUNCHCTL }, files: STATE }));
  out.push(cli(["schedule", "07:00"], { platform: "darwin", bin: { launchctl: LAUNCHCTL }, files: { ...STATE, [CFG]: 'output_dir = "<T>/papers"\n' } }));

  // archive
  const kept = (d: string, lead: string | null) => ({
    [`home/DayOnPaper/archive/${d.slice(0, 4)}/${d}/edition.json`]: JSON.stringify({ format: 2, saved_at: "x", model: "m", pages: 2, pdf: "paper.pdf",
      edition: { date: d, news_world: lead ? [{ headline: lead }] : [] } }),
    [`home/DayOnPaper/archive/${d.slice(0, 4)}/${d}/paper.pdf`]: "%PDF",
  });
  out.push(cli(["archive"]), cli(["archive"], { files: { ...kept("2026-12-12", "Talks resume"), ...kept("2025-01-02", null) } }));
  out.push(cli(["archive", "--year", "2025"], { files: { ...kept("2026-12-12", "Talks resume"), ...kept("2025-01-02", null) } }));
  out.push(cli(["archive", "--year=1999"], { files: kept("2026-12-12", "Talks") }));
  out.push(cli(["archive"], { files: { [CFG]: "[archive]\nenabled = false\n", ...kept("2026-12-12", "One") } }));
  out.push(cli(["archive"], { env: { DAYONPAPER_ARCHIVE: "off" } }));
  out.push(cli(["archive"], { files: { [CFG]: 'output_dir = "<T>/elsewhere"\n' } }));
  out.push(cli(["archive"], { files: { [CFG]: "not = [toml" } }));

  // doctor
  out.push(cli(["doctor"]), cli(["doctor"], { files: { [CFG]: READER } }));
  out.push(cli(["doctor"], { files: { [CFG]: READER }, bin: { chromium: CHROME } }));
  out.push(cli(["doctor"], { files: { [CFG]: READER }, env: { DAYONPAPER_CHROME: "/opt/chrome" } }));
  const tags = (names: unknown) => ({ body: JSON.stringify({ models: names }) });
  for (const [answer, extra] of [[tags([{ name: "gemma4:e4b" }]), ""], [tags([{ name: "gemma4:latest" }]), 'name = "gemma4"\n'],
    [tags([{ name: "llama3:8b" }]), ""], [tags([]), ""], [{ status: 500, body: "{}" }, ""], [{ body: "nope" }, ""], [{ body: "[]" }, ""],
    [tags([{ id: 1 }]), ""], [tags([{ name: 5 }]), ""], [{ raise: "ConnectError" }, 'ollama_url = "http://localhost:11434///"\n']] as [Canned, string][]) {
    out.push(cli(["doctor"], { files: { [CFG]: ollama(extra) }, http: { [TAGS]: answer } }));
  }
  out.push(cli(["doctor"], { files: { [CFG]: ollama('ollama_url = "http://box:9999"\n') }, http: { "http://box:9999/api/tags": tags([{ name: "gemma4:e4b" }]) } }));
  out.push(cli(["doctor"], { files: { [CFG]: '[model]\nprovider = "claude"\nname = "claude-haiku-5-5"\n' } }));
  out.push(cli(["doctor"], { files: { [CFG]: '[model]\nprovider = "claude"\n' }, env: { ANTHROPIC_API_KEY: "sk" } }));
  out.push(cli(["doctor"], { files: { [CFG]: '[model]\nprovider = "claude"\n' }, env: { ANTHROPIC_API_KEY: "" } }));
  out.push(cli(["doctor"], { files: { [CFG]: CAL_CFG } }));
  out.push(cli(["doctor"], { files: { [CFG]: CAL_CFG, "home/.config/dop/gcp-oauth.keys.json": "{}", "home/.config/google-calendar-mcp/tokens.json": "{}" },
    bin: { npx: CALENDAR, chromium: CHROME } }));
  out.push(cli(["doctor"], { files: { [CFG]: CAL_CFG, "xdg/google-calendar-mcp/tokens.json": "{}" }, env: { XDG_CONFIG_HOME: "<T>/xdg" } }));
  out.push(cli(["doctor"], { files: { [CFG]: CAL_CFG, "tok.json": "{}" }, env: { GOOGLE_CALENDAR_MCP_TOKEN_PATH: "<T>/tok.json" } }));
  out.push(cli(["doctor"], { files: { [CFG]: "[calendar]\nenabled = true\ncommand = \"cal-server\"\n" }, bin: { "cal-server": CALENDAR } }));
  out.push(cli(["doctor"], { files: { [CFG]: "[calendar]\nenabled = true\ncredentials = \"\"\n" } }));
  out.push(cli(["doctor"], { files: { [CFG]: "[printer]\nenabled = true\n" } }));
  out.push(cli(["doctor"], { files: { [CFG]: "[printer]\nenabled = true\n" }, bin: { lpstat: LPSTAT } }));
  out.push(cli(["doctor"], { files: { [CFG]: "[printer]\nenabled = true\nname = \"Home_Laser\"\n" }, bin: { lpstat: LPSTAT, chromium: CHROME } }));
  out.push(cli(["doctor"], { files: { [CFG]: "[printer]\nenabled = true\nname = \"Nope\"\n" }, bin: { lpstat: LPSTAT } }));
  out.push(cli(["doctor"], { files: { [CFG]: "[printer]\nenabled = true\n" }, bin: { lpstat: LPSTAT_NONE } }));

  // calendar-auth
  out.push(cli(["calendar-auth"], { files: { [CFG]: CAL_CFG } }));
  out.push(cli(["calendar-auth"], { files: { [CFG]: CAL_CFG, ...calendar([], { auth: 0 }) }, bin: { npx: CALENDAR } }));
  out.push(cli(["calendar-auth"], { files: { [CFG]: READER, ...calendar([], { auth: 3 }) }, bin: { npx: CALENDAR } }));
  out.push(cli(["calendar-auth"]));

  // run: the paper, through the command line
  out.push(cli(["run"]), cli(["run", "--demo", "--no-print"], { http: allFeedsDown }));
  out.push(cli(["run", "--demo"], { http: someNews, files: { [CFG]: READER } }));
  out.push(cli(["run", "--demo", "--date", "2026-02-28", "--no-print"], { http: someNews }));
  out.push(cli(["run", "--demo", "--date=20261201"], { http: someNews }));
  out.push(cli(["run", "--demo", "--date", "2026-W01-1"], { http: someNews }));
  out.push(cli(["run", "--demo", "--date", "yesterday"]), cli(["run", "--demo", "--date", "2026-02-30"]), cli(["run", "--demo", "--date", ""], { http: someNews }));
  out.push(cli(["run", "--no-archive"], { files: { [CFG]: READER }, http: someNews }));
  out.push(cli(["run"], { files: { [CFG]: READER, ...STATE }, http: someNews, bin: { chromium: CHROME, "xdg-open": XDG_OPEN } }));
  out.push(cli(["run", "--no-print"], { files: { [CFG]: READER + "\n[printer]\nenabled = true\n", ...STATE }, http: someNews,
    bin: { chromium: CHROME, lp: LP_OK, "xdg-open": XDG_OPEN } }));
  out.push(cli(["run"], { files: { [CFG]: READER + "\n[printer]\nenabled = true\nname = \"Office\"\n\n[delivery]\nmethod = \"print\"\n", ...STATE },
    http: someNews, bin: { chromium: CHROME, lp: LP_OK, "xdg-open": XDG_OPEN } }));
  out.push(cli(["run"], { files: { [CFG]: READER + "\n[printer]\nenabled = true\n\n[delivery]\nmethod = \"print\"\n", ...STATE },
    http: someNews, bin: { chromium: CHROME, lp: LP_FAIL, "xdg-open": XDG_OPEN } }));
  out.push(cli(["run", "--demo"], { files: { [CFG]: "not toml [" } }));

  // start (step 1) and setup (step 2)
  out.push(cli(["start", "--no-open"], { http: someNews }));
  out.push(cli(["start", "--no-open"], { http: allFeedsDown }));
  out.push(cli(["start"], { http: allFeedsDown }));
  out.push(cli(["start", "--no-open"], { http: someNews, files: { [CFG]: READER + '\n[model]\nprovider = "ollama"\n' } }));
  out.push(cli(["start", "--no-open"], { http: someNews, files: { [CFG]: READER, ...STATE }, bin: { chromium: CHROME, "xdg-open": XDG_OPEN } }));

  const geoHit = { body: JSON.stringify({ results: [{ name: "Seattle", latitude: 47.60621, longitude: -122.33207, timezone: "America/Los_Angeles", country_code: "US" }] }) };
  const geoParis = { body: JSON.stringify({ results: [{ name: "Paris", latitude: 48.85341, longitude: 2.3488, timezone: "Europe/Paris", country_code: "FR" }] }) };
  out.push(cli(["setup"], { stdin: "Ada\nSeattle, WA\njazz, chess and space\nsudoku and riddles\nfunny\n", http: { [GEO]: geoHit } }));
  out.push(cli(["setup"], { stdin: "\n\n  Ada Lovelace the Countess of Lovelace, mathematician  \n\n\n\n\n" }));
  out.push(cli(["setup"], { stdin: "Bo\nParis\n,, ,\nchess, chess, crossword, Word Search, riddle\nI like motivational ones\n", http: { [GEO]: geoParis } }));
  out.push(cli(["setup"], { stdin: "Bo\nAtlantis\nfood\nnone\nmix please\n", http: { [GEO]: { body: "{}" } } }));
  out.push(cli(["setup"], { stdin: "Cy\n\na,b,c,d,e,f,g,h,i,j\nconstructor, toString\nMOTIVATIONAL\n" }));
  out.push(cli(["setup"], { stdin: "Dee\nSeattle\nx\nsudoku\nfunny\n", http: { [GEO]: geoHit }, files: { [CFG]: READER + "\n# keep me\n[fun]\nquote = true\n" } }));
  out.push(cli(["setup"], { stdin: "Eve\nSeattle\nx\nchess\nfunny\n", http: { [GEO]: { status: 500 } }, files: { [CFG]: "reader = \"x\"\n" } }));

  // tool, as before
  out.push(cli(["tool"]), cli(["tool", "get_daily_quote", '{"mood": "tired"}']), cli(["tool", "nope"]), cli(["tool", "get_daily_quote", "-"], { stdin: '{"style": "funny"}' }));
  return out;
}

// ---- the daily run ---------------------------------------------------------------------------------

const run = (kwargs: Record<string, unknown>, more: Partial<CoreCase> = {}): CoreCase => ({ fn: "runner.run", args: [kwargs], ...more });

function runCases(): CoreCase[] {
  const out: CoreCase[] = [];
  const day = "2026-12-13";
  const H = [
    { section: "International", source: "BBC", title: "Talks resume in Geneva", description: "Diplomats met again." },
    { section: "Interest/jazz", source: "NPR", title: "Pianist wins prize", description: "" },
    { section: "Local/Seattle", source: "Seattle Times", title: "Ferry delayed by fog", description: "Expect delays." },
    { section: "Fun/Odd news", source: "UPI", title: "Goat elected mayor of small town", description: "The goat won by 3 votes." },
  ];
  const base = { day, headlines: H, weather: null, do_print: false, open_on_screen: false };

  // demo, no model
  out.push(run({ ...base }), run({ ...base, keep: false }), run({ ...base, headlines: [] }));
  out.push(run({ day, do_print: false, open_on_screen: false }, { http: someNews }));
  out.push(run({ day: null, headlines: H, do_print: false, open_on_screen: false }));
  out.push(run({ ...base }, { files: { [CFG]: 'timezone = "Pacific/Kiritimati"\n' } }));
  out.push(run({ ...base, weather: null }, { files: { [CFG]: READER + "latitude = 47.6\nlongitude = -122.3\n".replace(/^/, "") }, http: { [METEO]: METEO_OK } }));
  out.push(run({ ...base }, { files: { [CFG]: "latitude = 47.6\nlongitude = -122.3\nfahrenheit = false\n" }, http: { [METEO]: { status: 500 } } }));
  out.push(run({ ...base }, { files: { [CFG]: READER + "\n[fun]\nquote = false\npoem = \"off\"\n" } }));
  out.push(run({ ...base }, { files: { [CFG]: READER + "\n[fun]\nquote_style = \"funny\"\npoem = \"poem\"\n", [MOOD]: '{"2026-12-12": "tired"}' } }));
  out.push(run({ ...base, mood_log: "<T>/elsewhere.json" }, { files: { "elsewhere.json": '{"2026-12-12": "stressed"}' } }));
  out.push(run({ ...base, yesterday_events: YESTERDAY }));
  out.push(run({ ...base, events: EVENTS, birthday_events: BIRTHDAYS }, { files: { [CFG]: CAL_CFG } }));
  out.push(run({ ...base }, { files: { [CFG]: READER + '\n[[people]]\nname = "Sam"\nrelation = "sister"\nbirthday = "12-15"\nlikes = ["tea", "jazz"]\n\n[[people]]\nname = "Kim"\nanniversary = "2020-12-13"\n' } }));
  out.push(run({ ...base, market: [{ symbol: "AAPL", price: 212.5, change_pct: -3.4 }] },
    { files: { [CFG]: READER + '\n[finance]\nenabled = true\nbig_move_pct = 2\nstocks = [{ symbol = "aapl", shares = 10, buy_below = 220 }]\n' } }));
  out.push(run({ ...base }, { files: { [CFG]: READER + '\n[finance]\nenabled = true\nstocks = []\n' } }));
  out.push(run({ ...base }, { files: { [CFG]: READER + '\n[archive]\nenabled = false\n' } }));
  out.push(run({ ...base }, { files: { [CFG]: READER, "home/DayOnPaper/archive": "a file where the archive folder goes" } }));
  out.push(run({ ...base }, { files: { [CFG]: READER, "home/DayOnPaper/archive/2026/2026-12-13/edition.json": "{}", "home/DayOnPaper/archive/index.json": "{" } }));
  out.push(run({ ...base }, { files: { [CFG]: READER + '\n[puzzles]\nprefer = ["sudoku", "wordsearch"]\n' } }));

  // the calendar, through the fake MCP server
  out.push(run({ ...base, events: null, birthday_events: null, yesterday_events: null },
    { files: { [CFG]: CAL_CFG, ...calendar([events(EVENTS), events(BIRTHDAYS), events(YESTERDAY)]) }, bin: { npx: CALENDAR } }));
  out.push(run({ ...base, events: null, birthday_events: null, yesterday_events: null },
    { files: { [CFG]: CAL_CFG, ...calendar([events(EVENTS), { text: "Calendar API error: quota", isError: true }, { close: true }], { noise: true }) }, bin: { npx: CALENDAR } }));
  out.push(run({ ...base, events: null, birthday_events: null, yesterday_events: null },
    { files: { [CFG]: CAL_CFG, ...calendar([{ text: "x".repeat(400), isError: true }, { error: "boom" }, { text: "not json" }]) }, bin: { npx: CALENDAR } }));
  out.push(run({ ...base, events: null, birthday_events: null, yesterday_events: null }, { files: { [CFG]: CAL_CFG } }));
  out.push(run({ ...base, events: null, birthday_events: null, yesterday_events: null },
    { files: { [CFG]: CAL_CFG, ...calendar([], { startup: "exit" }) }, bin: { npx: CALENDAR } }));
  out.push(run({ ...base, events: null, yesterday_events: null },
    { files: { [CFG]: CAL_CFG.replace("contact_birthdays = true\n", 'calendars = ["work@acme.com", "primary"]\ncommand = "cal"\nargs = ["--fast"]\n'),
      ...calendar([events(EVENTS), events([])]) }, bin: { cal: CALENDAR } }));

  // a model: Ollama with canned replies (news, notes, gifts, poem, the fix), in the order they are asked
  const people = '\n[[people]]\nname = "Sam"\nrelation = "sister"\nbirthday = "12-15"\nlikes = ["tea"]\n';
  const full = { ...base, events: EVENTS };
  out.push(run(full, { files: { [CFG]: ollama() + people + '\n[fun]\npoem = "poem"\n' },
    http: { [OLLAMA]: [said(NEWS), said({ notes: [{ id: "e1", note: "Bring the Q4 numbers." }, { id: "zz", note: "stray" }] }),
      said({ gifts: [{ name: "Sam", gift_idea: "A tin of good loose-leaf tea and a strainer for her desk at work" }] }), said(POEM)] } }));
  out.push(run(full, { files: { [CFG]: ollama() + people },
    http: { [OLLAMA]: [said(`Sure! Here it is:\n${JSON.stringify(NEWS)}\nEnjoy.`), said("no json here"), said({ gifts: "nope" }), said(POEM), said({ lines: [] })] } }));
  out.push(run(full, { files: { [CFG]: ollama() }, http: { [OLLAMA]: [said(LONG_NEWS), said({ notes: [] }), said(POEM), said(POEM), said(NEWS)] } }));
  out.push(run(full, { files: { [CFG]: ollama() }, http: { [OLLAMA]: [said(LONG_NEWS), said({ notes: [] }), said(POEM), said(POEM), said({ lead_note: 5 })] } }));
  out.push(run(full, { files: { [CFG]: ollama() }, http: { [OLLAMA]: [said({ ...NEWS, news_world: [{ headline: "only a headline" }] }), said({}), said(POEM), said(POEM), said("garbage")] } }));
  out.push(run(full, { files: { [CFG]: ollama() }, http: { [OLLAMA]: { status: 404, body: '{"error":"model not found"}' } } }));
  out.push(run(full, { files: { [CFG]: ollama() }, http: { [OLLAMA]: { status: 500, body: "boom" } } }));
  out.push(run(full, { files: { [CFG]: ollama('timeout = 30\nnum_ctx = 4096\nollama_url = "http://gpu:11434/"\n') }, http: { "http://gpu:11434/api/chat": said(NEWS) } }));
  out.push(run(full, { files: { [CFG]: ollama() } }));
  out.push(run(full, { files: { [CFG]: ollama() }, http: { [OLLAMA]: { body: "{}" } } }));
  out.push(run(full, { files: { [CFG]: ollama() }, http: { [OLLAMA]: { body: '{"message": "hi"}' } } }));
  out.push(run(full, { files: { [CFG]: ollama() }, http: { [OLLAMA]: { body: '{"message": {"content": null}}' } } }));
  out.push(run(full, { files: { [CFG]: ollama() }, http: { [OLLAMA]: [said("{ broken json }"), said('{"notes": [}')] } }));
  out.push(run({ ...full, headlines: [] }, { files: { [CFG]: ollama() }, http: { [OLLAMA]: said({ notes: [{ id: "e1", note: "x" }] }) } }));
  out.push(run(full, { files: { [CFG]: '[model]\nprovider = "mystery"\n' } }));

  // Claude
  const claude = '[model]\nprovider = "claude"\nname = "claude-haiku-5-5"\n';
  out.push(run(full, { files: { [CFG]: claude } }));
  out.push(run(full, { files: { [CFG]: claude }, env: { ANTHROPIC_API_KEY: "sk-test" },
    http: { [CLAUDE]: [claudeSaid(JSON.stringify(NEWS), [{ type: "thinking", thinking: "hm" }]), claudeSaid('{"notes": []}'), claudeSaid(JSON.stringify(POEM))] } }));
  out.push(run(full, { files: { [CFG]: '[model]\nprovider = "claude"\n' }, env: { ANTHROPIC_API_KEY: "sk-test" },
    http: { [CLAUDE]: [{ status: 401, body: '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}' },
      { status: 529, body: "{}" }, { status: 529, body: "{}" }, { status: 529, body: '{"error": "overloaded"}' }, { status: 500, body: "plain" }] } }));
  out.push(run(full, { files: { [CFG]: claude }, env: { ANTHROPIC_API_KEY: "sk-test" }, http: { [CLAUDE]: [{ raise: "ConnectError" }, { raise: "ConnectError" }, claudeSaid(JSON.stringify(NEWS))] } }));

  // render: trim the news until it fits on two pages; printing and opening
  const chrome = (pages: number[]) => ({ "state/pages.json": JSON.stringify(pages) });
  out.push(run({ ...base, headlines: [...H, ...H.map((h) => ({ ...h, title: h.title + " again" }))] }, { files: chrome([4, 3, 3, 2]), bin: { chromium: CHROME } }));
  out.push(run({ ...base }, { files: chrome([3]), bin: { chromium: CHROME } }));
  out.push(run({ ...base }, { files: chrome([0]), bin: { chromium: CHROME } }));
  out.push(run({ ...base }, { files: chrome([1]), bin: { chromium: CHROME } }));
  out.push(run({ ...base, do_print: null, open_on_screen: true }, { files: { ...chrome([2]), [CFG]: READER }, bin: { chromium: CHROME, "xdg-open": XDG_OPEN } }));
  out.push(run({ ...base, do_print: null, open_on_screen: true }, { files: { ...chrome([2]), [CFG]: READER }, bin: { chromium: CHROME } }));
  out.push(run({ ...base, do_print: true, open_on_screen: true }, { files: { ...chrome([2]), ...STATE, [CFG]: READER + "\n[printer]\nname = \"Home_Laser\"\nduplex = false\n\n[delivery]\nmethod = \"print\"\n" },
    bin: { chromium: CHROME, lp: LP_OK, "xdg-open": XDG_OPEN } }));
  out.push(run({ ...base, do_print: null, open_on_screen: true }, { files: { ...chrome([2]), ...STATE, [CFG]: READER + "\n[printer]\nenabled = true\n\n[delivery]\nmethod = \"chat\"\n" },
    bin: { chromium: CHROME, lp: LP_OK, "xdg-open": XDG_OPEN } }));
  out.push(run({ ...base, do_print: null, open_on_screen: false }, { files: { ...chrome([2]), ...STATE, [CFG]: READER + "\n[printer]\nenabled = true\n\n[delivery]\nmethod = \"print\"\n" },
    bin: { chromium: CHROME, lp: LP_FAIL, "xdg-open": XDG_OPEN } }));
  out.push(run({ ...base, do_print: true }, { files: { ...chrome([2]), [CFG]: READER }, bin: { chromium: CHROME } }));
  out.push(run({ ...base, do_print: true }, { files: { [CFG]: READER } }));
  return out;
}

// ---- the calendar, the model client and the writer, one call at a time ----------------------------

function pieceCases(): CoreCase[] {
  const out: CoreCase[] = [];
  const cal = { credentials: "~/oauth.json" };
  const le = (args: unknown[], answers: unknown[], more: Partial<CoreCase> = {}): CoreCase =>
    ({ fn: "calendar.list_events", args, files: calendar(answers), bin: { npx: CALENDAR }, ...more });
  out.push(le([cal, "2026-12-13", "America/New_York"], [events(EVENTS)]));
  out.push(le([{}, "2026-12-31", "UTC", 3], [events([])]));
  out.push(le([{ calendars: ["a@b.c"] }, "2026-02-28", "Asia/Tokyo", 16, ["addressbook#contacts@group.v.calendar.google.com"]], [{ text: "{}" }]));
  out.push(le([{ calendars: ["a@b.c"] }, "2026-02-28", "Asia/Tokyo", 1, []], [{ text: '{"events": null}' }]));
  out.push(le([{ credentials: "" }, "2026-12-13", "UTC"], [{ text: "nope", isError: true }]));
  out.push(le([{ credentials: "/abs//path/./x.json" }, "2026-12-13", "UTC"], [{ close: true }]));
  out.push(le([cal, "2026-12-13", "UTC"], [{ error: "Invalid calendarId" }]));
  out.push(le([cal, "2026-12-13", "UTC"], [{ text: "[1, 2]" }]));
  out.push(le([{ command: "missing-program" }, "2026-12-13", "UTC"], [events([])]));
  out.push({ fn: "calendar.list_events", args: [{ command: "notes.txt" }, "2026-12-13", "UTC"], files: { "notes.txt": "x" } });

  const bs = (events: unknown[], tz: string, skip: string[] = [], max = 3, day: string | null = "2026-12-13"): CoreCase =>
    ({ fn: "calendar.build_schedule", args: [events, tz, skip, max, day] });
  out.push(bs(EVENTS, "America/New_York", ["lunch"]), bs(EVENTS, "America/Los_Angeles"), bs(EVENTS, "Asia/Kolkata", [], 1), bs(EVENTS, "UTC", [], 0, null));
  out.push(bs(EVENTS, "Europe/London", ["STAND"], 5, "2026-12-14"), bs([], "UTC"), bs(YESTERDAY, "America/New_York", [], 3, "2026-12-12"));
  out.push(bs([ev("d1", "DST", "2026-03-08T01:30:00-05:00", "2026-03-08T03:30:00-04:00", { attendees: [{ email: "a@x.com" }, { email: "b@y.com" }] })], "America/New_York", [], 3, "2026-03-08"));
  out.push(bs([ev("z", "Zulu", "2026-12-13T05:00:00Z", "2026-12-13T05:00:00Z")], "UTC"));
  out.push(bs([ev("z", "Bad", "not a date", "")], "UTC"));
  out.push(bs(EVENTS, "Mars/Olympus"));

  for (const t of ['{"a": 1}', '  {"a": 1}  ', 'text {"a": {"b": 2}} more', "[1, 2]", "no json", "", "{ broken }", 'x {"a": 1} y {"b": 2} z', "x".repeat(300), "é ünïcode ☃"]) {
    out.push({ fn: "llm._extract_json", args: [t] });
  }
  for (const m of [{ provider: "demo" }, { provider: "ollama", name: "gemma4:e4b" }, { provider: "claude" }, {}, { provider: "x", name: 5 }]) out.push({ fn: "llm.label", args: [m] });

  const cj = (cfg: unknown, http: Record<string, Canned | Canned[]> = {}, env: Record<string, string> = {}): CoreCase =>
    ({ fn: "llm.complete_json", args: [cfg, "System says.", "User says: ünïcode ☃", { type: "object" }], http, env });
  out.push(cj({ provider: "ollama" }, { [OLLAMA]: said({ ok: true }) }), cj({}, { [OLLAMA]: said("[1]") }));
  out.push(cj({ provider: "ollama", name: "x" }, { [OLLAMA]: { status: 404 } }), cj({ provider: "ollama" }, { [OLLAMA]: { status: 404 } }));
  out.push(cj({ provider: "ollama" }, { [OLLAMA]: { status: 503, body: "busy" } }), cj({ provider: "ollama" }, { [OLLAMA]: { status: 302, body: "" } }));
  out.push(cj({ provider: "ollama" }, { [OLLAMA]: { body: '{"message": {"content": 5}}' } }), cj({ provider: "ollama" }, { [OLLAMA]: { body: "[]" } }));
  out.push(cj({ provider: "ollama" }, { [OLLAMA]: { raise: "ReadTimeout" } }), cj({ provider: "ollama", timeout: 1.5, num_ctx: 2048, name: "q" }, { [OLLAMA]: said("{}") }));
  out.push(cj({ provider: "claude" }), cj({ provider: "claude", name: "claude-x" }, { [CLAUDE]: claudeSaid('{"ok": 1}') }, { ANTHROPIC_API_KEY: "k" }));
  out.push(cj({ provider: "claude" }, { [CLAUDE]: { status: 400, body: '{"type": "error", "error": {"message": "bad"}}' } }, { ANTHROPIC_API_KEY: "k" }));
  out.push(cj({ provider: "claude" }, { [CLAUDE]: [{ status: 429 }, { status: 429 }, { status: 429, body: "slow down" }] }, { ANTHROPIC_API_KEY: "k" }));
  out.push(cj({ provider: "claude" }, { [CLAUDE]: [{ status: 503 }, claudeSaid('{"ok": 2}')] }, { ANTHROPIC_API_KEY: "k" }));
  out.push(cj({ provider: "claude" }, { [CLAUDE]: claudeSaid("") }, { ANTHROPIC_API_KEY: "k" }));
  out.push(cj({ provider: "openai" }), cj({ provider: null }));

  const H = [{ section: "Local/Seattle", source: "KING 5", title: "Ferry back", description: "" },
    { section: "Interest/chess", source: "Chess.com", title: "Grandmaster, 12, wins", description: "A record — again." }];
  const OL = { provider: "ollama", name: "m" };
  out.push({ fn: "writer.write_news", args: [OL, H, ["chess"], "Seattle", "fun"], http: { [OLLAMA]: said(NEWS) } });
  out.push({ fn: "writer.write_news", args: [OL, H, [], null, "serious"], http: { [OLLAMA]: { status: 500 } } });
  out.push({ fn: "writer.write_news", args: [OL, [], [], null] });
  out.push({ fn: "writer.write_news", args: [{ provider: "demo" }, H, [], "X"] });
  const S = [{ id: "e1", start: "10:00", end: "11:00", title: "Review", with: ["Bob"], description: "word ".repeat(40), location: "Room 1", score: 5, important: true },
    { id: "e2", start: "12:00", end: "13:00", title: "Lunch", with: [], description: "", location: "", score: -99, important: false },
    { id: "e3", start: "14:00", end: "15:00", title: "1:1", with: ["Cy"], description: "", location: "", score: 2, important: true }];
  out.push({ fn: "writer.write_notes", args: [OL, S], http: { [OLLAMA]: said({ notes: [{ id: "e3", note: "Ask about goals." }] }) } });
  out.push({ fn: "writer.write_notes", args: [OL, S], http: { [OLLAMA]: said({ notes: [{ note: "no id" }, "string"] }) } });
  out.push({ fn: "writer.write_notes", args: [{ provider: "demo" }, S] });
  const O = [{ name: "Sam", kind: "birthday", when: "Tue Dec 15", days_away: 2, relation: "sister", detail: "turns 30", likes: ["tea"] },
    { name: "Kim", kind: "anniversary", when: "today", days_away: 0 }];
  out.push({ fn: "writer.write_gifts", args: [OL, O], http: { [OLLAMA]: said({ gifts: [{ name: "Sam", gift_idea: "Tea" }] }) } });
  out.push({ fn: "writer.write_gifts", args: [OL, O], http: { [OLLAMA]: said("{}") } });
  out.push({ fn: "writer.write_gifts", args: [OL, O] });
  const ctx = { date: "Sunday, December 13", city: "Seattle", weather: null, first_meeting: "Review", meetings_today: 2, birthday_today: null, yesterday_felt: "good" };
  out.push({ fn: "writer.write_poem", args: [OL, "2026-12-13", "poem", ctx], http: { [OLLAMA]: said(POEM) } });
  out.push({ fn: "writer.write_poem", args: [OL, "2026-12-13", "haiku", ctx], http: { [OLLAMA]: [said(POEM), said({ title: "x", lines: ["a b c"] })] } });
  out.push({ fn: "writer.write_poem", args: [OL, "2026-12-14", "haiku", ctx], http: { [OLLAMA]: said("bad") } });
  out.push({ fn: "writer.write_poem", args: [OL, "2027-01-01", "poem", ctx], http: { [OLLAMA]: said({ title: "One two three four five", lines: ["a", " ", "b", "c d e f g h i j k l m"] }) } });
  out.push({ fn: "writer.write_poem", args: [{ provider: "demo" }, "2026-12-13", "off", ctx] }, { fn: "writer.write_poem", args: [{ provider: "demo" }, "2026-12-13", "limerick", ctx] });
  const draft = { date: "2026-12-13", reader: "Ada", city: null, weather: null, ...NEWS, schedule: [], all_day: [], quote: null, poem: null, markets: [], market_flags: [], occasions: [] };
  out.push({ fn: "writer.assemble", args: [OL, draft] });
  out.push({ fn: "writer.assemble", args: [OL, { ...draft, ...LONG_NEWS }], http: { [OLLAMA]: said(NEWS) } });
  out.push({ fn: "writer.assemble", args: [OL, { ...draft, ...LONG_NEWS }], http: { [OLLAMA]: { status: 500 } } });
  out.push({ fn: "writer.assemble", args: [{ provider: "demo" }, { ...draft, ...LONG_NEWS, lead_note: "word ".repeat(40) }] });
  out.push({ fn: "writer.assemble", args: [OL, { ...draft, date: "not a date" }] });
  return out;
}

export function standaloneCases(): CoreCase[] {
  return [...cliCases(), ...runCases(), ...pieceCases()];
}
