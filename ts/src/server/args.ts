// The command line's words, read the way Python's argparse reads dayonpaper/cli.py's parser
// (Python 3.13): the same usage and help text, the same errors (exit code 2) and the same
// leniencies, such as unique abbreviations (--no-p for --no-print), --date=YYYY-MM-DD, "--" before
// arguments that start with a dash, and options mixed in among the positional arguments.
//
// The help text is argparse's at 80 columns, which is what it prints when its output is not a
// terminal; in a wider or narrower terminal Python wraps the long lines differently.
import { pyInt } from "../logic/py.js";
import { pyRepr } from "../schema.js";

interface Opt { flag: string; dest: string; value?: "str" | "int" }
interface Pos { dest: string; optional?: boolean; dflt?: string }
interface Spec { opts: Opt[]; pos: Pos[]; usage: string; help: string }

export type Parsed = Record<string, string | number | boolean | null> & { cmd: string };

/** Thrown to stop: `code` is the exit code, `out` and `err` what to print first. */
export class Exit {
  constructor(readonly code: number, readonly out = "", readonly err = "") {}
}

const CMDS = ["start", "setup", "init", "doctor", "calendar-auth", "printers", "mood", "run", "archive", "schedule", "unschedule", "mcp", "tool"];
const CHOICES = `{${CMDS.join(",")}}`;
const HELP_LINE = "  -h, --help  show this help message and exit\n";

const MAIN_USAGE = `usage: day-on-paper [-h]\n                    ${CHOICES} ...\n`;
const MAIN_HELP = MAIN_USAGE + `
Your day on paper.

positional arguments:
  ${CHOICES}
    start               step 1: your first paper in under a minute, nothing to
                        set up
    setup               step 2: five quick questions to make the paper yours
    mood                log how today felt: great, good, meh, tired, stressed
    archive             list the papers kept on this computer
    tool                run one of the MCP server's tools from a terminal and
                        print JSON

options:
  -h, --help            show this help message and exit
`;

const bare = (cmd: string): Spec => {
  const usage = `usage: day-on-paper ${cmd} [-h]\n`;
  return { opts: [], pos: [], usage, help: `${usage}\noptions:\n${HELP_LINE}` };
};

const SPECS: Record<string, Spec> = {
  start: {
    opts: [{ flag: "--no-open", dest: "no_open" }], pos: [],
    usage: "usage: day-on-paper start [-h] [--no-open]\n",
    help: "usage: day-on-paper start [-h] [--no-open]\n\noptions:\n" + HELP_LINE + "  --no-open   don't open the paper when it's ready\n",
  },
  setup: bare("setup"),
  init: bare("init"),
  doctor: bare("doctor"),
  "calendar-auth": bare("calendar-auth"),
  printers: bare("printers"),
  mood: {
    opts: [], pos: [{ dest: "feeling" }],
    usage: "usage: day-on-paper mood [-h] feeling\n",
    help: "usage: day-on-paper mood [-h] feeling\n\npositional arguments:\n  feeling\n\noptions:\n" + HELP_LINE,
  },
  run: {
    opts: [{ flag: "--demo", dest: "demo" }, { flag: "--no-print", dest: "no_print" }, { flag: "--date", dest: "date", value: "str" },
      { flag: "--no-archive", dest: "no_archive" }],
    pos: [],
    usage: "usage: day-on-paper run [-h] [--demo] [--no-print] [--date DATE] [--no-archive]\n",
    help: "usage: day-on-paper run [-h] [--demo] [--no-print] [--date DATE] [--no-archive]\n\noptions:\n" +
      "  -h, --help    show this help message and exit\n" +
      "  --demo        no model, no calendar\n" +
      "  --no-print\n" +
      "  --date DATE   YYYY-MM-DD (default: today)\n" +
      "  --no-archive  don't keep a copy in the archive\n",
  },
  archive: {
    opts: [{ flag: "--year", dest: "year", value: "int" }], pos: [],
    usage: "usage: day-on-paper archive [-h] [--year YEAR]\n",
    help: "usage: day-on-paper archive [-h] [--year YEAR]\n\noptions:\n" +
      "  -h, --help   show this help message and exit\n" +
      "  --year YEAR  only this year\n",
  },
  schedule: {
    opts: [], pos: [{ dest: "at" }],
    usage: "usage: day-on-paper schedule [-h] at\n",
    help: "usage: day-on-paper schedule [-h] at\n\npositional arguments:\n  at          HH:MM, 24-hour\n\noptions:\n" + HELP_LINE,
  },
  unschedule: bare("unschedule"),
  mcp: bare("mcp"),
  tool: {
    opts: [], pos: [{ dest: "name", optional: true }, { dest: "args", optional: true, dflt: "{}" }],
    usage: "usage: day-on-paper tool [-h] [name] [args]\n",
    help: "usage: day-on-paper tool [-h] [name] [args]\n\npositional arguments:\n" +
      "  name        tool name; leave out to list the tools\n" +
      "  args        the tool's arguments as a JSON object, @file.json to read them\n" +
      "              from a file, or - for stdin\n\noptions:\n" + HELP_LINE,
  },
};

const fail = (usage: string, prog: string, msg: string) => new Exit(2, "", `${usage}${prog}: error: ${msg}\n`);

type Kind = { kind: "A" } | { kind: "O"; flag: string | null; explicit: string | null };

/** argparse's _parse_optional: is this an option (and which), or an argument? */
function classify(arg: string, flags: string[], usage: string, prog: string): Kind {
  if (!arg.startsWith("-")) return { kind: "A" };
  if (flags.includes(arg)) return { kind: "O", flag: arg, explicit: null };
  if (arg.length === 1) return { kind: "A" };
  const eq = arg.indexOf("=");
  if (eq >= 0 && flags.includes(arg.slice(0, eq))) return { kind: "O", flag: arg.slice(0, eq), explicit: arg.slice(eq + 1) };
  let matches: { flag: string; explicit: string | null }[] = [];
  if (arg.startsWith("--")) {
    const prefix = eq >= 0 ? arg.slice(0, eq) : arg;
    matches = flags.filter((f) => f.startsWith(prefix)).map((f) => ({ flag: f, explicit: eq >= 0 ? arg.slice(eq + 1) : null }));
  } else {
    for (const f of flags) {
      if (f === arg.slice(0, 2)) matches.push({ flag: f, explicit: arg.slice(2) });
      else if (f.startsWith(arg)) matches.push({ flag: f, explicit: null });
    }
  }
  if (matches.length > 1) throw fail(usage, prog, `ambiguous option: ${arg} could match ${matches.map((m) => m.flag).join(", ")}`);
  if (matches.length === 1) return { kind: "O", ...matches[0]! };
  if (/^-\d+$|^-\d*\.\d+$/.test(arg)) return { kind: "A" };
  if (arg.includes(" ")) return { kind: "A" };
  return { kind: "O", flag: null, explicit: null };
}

/** One parser's words: its options and positional arguments, and what it doesn't know (extras). */
function parseOne(args: string[], spec: Spec, prog: string, values: Parsed, extras: string[]): void {
  const flags = ["-h", "--help", ...spec.opts.map((o) => o.flag)];
  const dash = args.indexOf("--");
  const kinds = args.map((a, i) => (dash >= 0 && i > dash ? { kind: "A" as const } : i === dash ? null : classify(a, flags, spec.usage, prog)));
  for (const o of spec.opts) values[o.dest] = o.value ? null : false;
  for (const p of spec.pos) if (p.optional) values[p.dest] = p.dflt ?? null;
  let slot = 0;
  let took = false; // the word before was taken by a positional argument
  for (let i = 0; i < args.length; i++) {
    const k = kinds[i];
    const arg = args[i]!;
    if (k === null || k === undefined) {
      // the first "--" goes with the positional argument next to it (Python 3.13's argparse);
      // with none, it's an argument nobody wanted
      const next = slot < spec.pos.length && (spec.pos[slot]!.optional || kinds[i + 1]?.kind === "A");
      if (!next && !took) extras.push(arg);
      took = false;
      continue;
    }
    took = false;
    if (k.kind === "A") {
      if (slot < spec.pos.length) {
        values[spec.pos[slot++]!.dest] = arg;
        took = true;
      } else extras.push(arg);
      continue;
    }
    if (k.flag === null) {
      extras.push(arg);
      continue;
    }
    if (k.flag === "-h" || k.flag === "--help") {
      if (k.explicit !== null && k.flag === "--help") throw fail(spec.usage, prog, `argument -h/--help: ignored explicit argument ${pyRepr(k.explicit)}`);
      throw new Exit(0, spec.help);
    }
    const opt = spec.opts.find((o) => o.flag === k.flag)!;
    if (!opt.value) {
      if (k.explicit !== null) throw fail(spec.usage, prog, `argument ${opt.flag}: ignored explicit argument ${pyRepr(k.explicit)}`);
      values[opt.dest] = true;
      continue;
    }
    let v: string;
    if (k.explicit !== null) v = k.explicit;
    else if (i + 1 < args.length && kinds[i + 1]?.kind === "A") v = args[++i]!;
    else throw fail(spec.usage, prog, `argument ${opt.flag}: expected one argument`);
    if (opt.value === "int") {
      try {
        values[opt.dest] = pyInt(v);
      } catch {
        throw fail(spec.usage, prog, `argument ${opt.flag}: invalid int value: ${pyRepr(v)}`);
      }
    } else values[opt.dest] = v;
  }
  const missing = spec.pos.slice(slot).filter((p) => !p.optional).map((p) => p.dest);
  if (missing.length) throw fail(spec.usage, prog, `the following arguments are required: ${missing.join(", ")}`);
}

/** parse_args: the command and its values, or Exit with argparse's help or error. */
export function parseArgs(argv: string[]): Parsed {
  const extras: string[] = [];
  let i = 0;
  let cmd: string | undefined;
  for (; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--") { cmd = argv[i + 1]; i += 1; break; }
    const k = classify(a, ["-h", "--help"], MAIN_USAGE, "dayonpaper");
    if (k.kind === "A") { cmd = a; break; }
    if (k.flag) {
      if (k.explicit !== null && k.flag === "--help") throw fail(MAIN_USAGE, "dayonpaper", `argument -h/--help: ignored explicit argument ${pyRepr(k.explicit)}`);
      throw new Exit(0, MAIN_HELP);
    }
    extras.push(a);
  }
  if (cmd === undefined) throw fail(MAIN_USAGE, "dayonpaper", "the following arguments are required: cmd");
  if (!CMDS.includes(cmd)) {
    throw fail(MAIN_USAGE, "dayonpaper", `argument cmd: invalid choice: ${pyRepr(cmd)} (choose from ${CMDS.map((c) => pyRepr(c)).join(", ")})`);
  }
  const values = { cmd } as Parsed;
  parseOne(argv.slice(i + 1), SPECS[cmd]!, `day-on-paper ${cmd}`, values, extras);
  if (extras.length) throw fail(MAIN_USAGE, "dayonpaper", `unrecognized arguments: ${extras.join(" ")}`);
  return values;
}
