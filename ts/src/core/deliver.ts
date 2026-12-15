// Getting the paper to the reader, printed, shown in the chat or both: ported from
// dayonpaper/deliver.py. delivery.method in config.toml is "both" (the default), "chat" or "print";
// if printing fails, the paper is shown in the chat instead.
import { spawn } from "node:child_process";
import { pyGet, pyOr } from "../logic/py.js";
import { PyError } from "../render/py.js";
import type { Config } from "./config.js";
export { pageImages } from "./pages.js";

export const METHODS = ["both", "chat", "print"] as const;
export const DEFAULT_METHOD = "both";

/** method: the reader's delivery method, or "both" when it is missing or not one of the three. */
export function method(cfg: Config | null | undefined): string {
  const raw = pyOr(pyGet(pyOr(cfg ? cfg.delivery : null, {}), "method"), DEFAULT_METHOD);
  if (typeof raw !== "string") throw new PyError("AttributeError", `'${typeof raw}' object has no attribute 'lower'`);
  const m = raw.toLowerCase();
  return (METHODS as readonly string[]).includes(m) ? m : DEFAULT_METHOD;
}

export const wantsPrint = (m: string) => m === "both" || m === "print";
export const wantsChat = (m: string) => m === "both" || m === "chat";

/** open_file: open the PDF in the computer's viewer (Preview on a Mac). Used by the command line. */
export function openFile(path: string): Promise<boolean> {
  const cmd = process.platform === "darwin" ? "open" : "xdg-open";
  return new Promise((done) => {
    try {
      const p = spawn(cmd, [path], { stdio: "ignore" });
      p.on("error", () => done(false));
      p.on("exit", (code) => done(code === 0));
    } catch {
      done(false);
    }
  });
}

export const HINTS: [string, string][] = [ // (text in the lp error, plain-language hint)
  ["no default destination", "There's no default printer. Pick one in System Settings › Printers & Scanners, " +
                             "or set [printer] name in ~/.dayonpaper/config.toml (see `day-on-paper printers`)."],
  ["does not exist", "That printer name isn't on this computer. Run `day-on-paper printers` to see the exact names."],
  ["not accepting", "The printer is paused or offline. Open System Settings › Printers & Scanners and resume it."],
  ["lp not found", "This computer has no print system (CUPS). Macs have it built in; on Linux install cups."],
  ["unable to connect", "The print service isn't running. On a Mac, restarting usually fixes it."],
  ["forbidden", "This app isn't allowed to print. Check your Mac's privacy settings for the app running Day on Paper."],
];

/** explain_print_error: a plain-language hint for an lp error. */
export function explainPrintError(error: string): string {
  const low = (error || "").toLowerCase();
  for (const [needle, hint] of HINTS) if (low.includes(needle)) return hint;
  return "The printer didn't accept the job. Check that it's on and connected, then try `day-on-paper printers`.";
}
