// render.build from dayonpaper/render.py: edition -> HTML file -> PDF, with the same file names
// (dayonpaper-YYYY-MM-DD.html and .pdf) in the same folder (DAYONPAPER_OUT, else ~/DayOnPaper),
// the same result and the same note when no browser can make the PDF.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { stored, todaysPuzzles } from "../logic/puzzles.js";
import { renderHtml, type Puzzle } from "../render/template.js";
import type { Edition } from "../schema.js";
import { htmlToPdf, PdfError } from "./pdf.js";
import { expanduser } from "./py.js";

/** output_dir: DAYONPAPER_OUT, else ~/DayOnPaper; made if missing. */
export function outputDir(): string {
  const env = process.env.DAYONPAPER_OUT;
  const d = env === undefined ? join(homedir(), "DayOnPaper") : env === "" ? "." : env; // Path("") is "."
  mkdirSync(d, { recursive: true });
  return d;
}

export interface Built {
  html_path: string;
  pdf_path: string | null;
  pages: number | null;
  /** the day's puzzles as the archive keeps them (no drawn board) */
  puzzles: Record<string, unknown>[];
  engine?: string;
  note?: string;
}

export async function build(edition: Edition, modelLabel = "unknown", out?: string | null,
  puzzlePrefs?: readonly string[] | null, chessSource = "builtin",
  extraPage?: { html: string; css: string } | null /* page three (optional): page three */): Promise<Built> {
  const dir = out ? expanduser(out) : outputDir();
  mkdirSync(dir, { recursive: true });
  const pz = todaysPuzzles(edition.date, puzzlePrefs, edition.puzzle_words, chessSource);
  let html = renderHtml(edition, { puzzles: pz as Puzzle[], model_label: modelLabel });
  if (extraPage) { // page three (optional): add page three after page two
    html = html.replace("</style>\n</head>", `${extraPage.css}</style>\n</head>`).replace("\n</body>", `${extraPage.html}\n</body>`);
  }

  const stem = `dayonpaper-${edition.date}`;
  const htmlPath = join(dir, `${stem}.html`);
  writeFileSync(htmlPath, html, "utf-8");

  const result: Built = { html_path: htmlPath, pdf_path: null, pages: null, puzzles: stored(pz as unknown as Record<string, unknown>[]) };
  const pdfPath = join(dir, `${stem}.pdf`);
  try {
    const r = await htmlToPdf(htmlPath, pdfPath);
    Object.assign(result, { pdf_path: pdfPath, pages: r.pages, engine: r.engine });
  } catch (e) {
    if (!(e instanceof PdfError)) throw e;
    result.note = "No PDF engine found, so only the HTML was written (it prints well from any browser). " +
      `Install Google Chrome to get PDFs and automatic printing. Details: ${e.message}`;
  }
  return result;
}
