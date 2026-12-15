// The standalone daily run, `dayonpaper run`: ported from dayonpaper/runner.py.
//   1. gather, in code only: news, weather, calendar, birthdays, yesterday's mood, stocks
//   2. write: the model's only jobs (news bites, meeting notes, gift ideas, a poem)
//   3. check against the Edition schema: one fix-up ask, then fit in code
//   4. render HTML and PDF, dropping news until it fits on two pages; keep a copy in the archive
//   5. deliver: print, and/or open it on screen
import { join } from "node:path";
import * as archive from "../core/archive.js";
import { build, type Built } from "../core/build.js";
import { clock } from "../core/clock.js";
import { dopHome, outDir, type Config } from "../core/config.js";
import { method, openFile, explainPrintError, wantsChat, wantsPrint } from "../core/deliver.js";
import { printPdf } from "../core/printing.js";
import { getQuotes } from "../core/quotes.js";
import { buildFeeds, getHeadlines, getWeather, type Headline } from "../core/sources.js";
import { errorMessage } from "../core/py.js";
import { evaluate, type Stock } from "../logic/finance.js";
import { quoteFor, yesterday } from "../logic/mood.js";
import { fromCalendar, fromPeople, merge } from "../logic/occasions.js";
import { addDays, pyGet, pyItem, pyOr, pyTruthy } from "../logic/py.js";
import { pyFixed, pyStr } from "../render/py.js";
import { editionJson } from "../schema.js";
import { buildSchedule, calendarSource, todayIn, type CalendarEvent, type CalendarSource } from "./calendar.js";
import { label } from "./llm.js";
import { str } from "./repr.js";
import { assemble, errorName, NEWS_KEYS, poemDate, writeGifts, writeNews, writeNotes, writePoem, type Log } from "./writer.js";
import { cmd } from "../core/command.js";

/** What a test (or `dayonpaper start`) can hand the run instead of fetching it. */
export interface RunOptions {
  day?: string | null;
  doPrint?: boolean | null;
  events?: CalendarEvent[] | null;
  yesterdayEvents?: CalendarEvent[] | null;
  moodLog?: string | null;
  weather?: Record<string, unknown> | null;
  birthdayEvents?: CalendarEvent[] | null;
  headlines?: Headline[] | null;
  market?: Record<string, unknown>[] | null;
  log?: Log;
  openOnScreen?: boolean;
  keep?: boolean;
  /** the calendar to read; by default the one config.toml's [calendar] section names */
  calendar?: CalendarSource;
}

export type RunResult = Omit<Built, "puzzles"> & { puzzles?: unknown; archive?: unknown; print?: unknown };

const cut = (s: string, n: number) => Array.from(s).slice(0, n).join("");

/** run: make today's paper (or `day`'s), and print and/or open it as the reader chose. */
export async function run(cfg: Config, o: RunOptions = {}): Promise<RunResult> {
  const t0 = Date.now();
  const log = o.log ?? ((line: string) => process.stdout.write(line + "\n"));
  const tz = cfg.timezone as string;
  const day = o.day || todayIn(tz, clock.now());
  log(`Day on Paper · ${day} · ${label(cfg.model)}`);
  const interests = pyGet(cfg.news, "interests", []) as string[];

  // 1. Gather (code only, no model) -------------------------------------------------------------
  let headlines = o.headlines ?? null;
  if (headlines === null) {
    const h = await getHeadlines(buildFeeds(cfg.news, cfg.city));
    headlines = h.items;
    for (const [sec, err] of Object.entries(h.errors)) log(`  ! feed ${sec}: ${err}`);
  }
  log(`  news: ${headlines.length} headlines · interests: ${interests.join(", ") || "none set"}`);

  let weather: Record<string, unknown> | null = o.weather ?? null;
  if (weather === null && cfg.latitude !== null && cfg.latitude !== undefined) {
    weather = (await getWeather(cfg.latitude as number, cfg.longitude as number, pyTruthy(cfg.fahrenheit))) as Record<string, unknown> | null;
  }

  const cal = cfg.calendar;
  const source = o.calendar ?? calendarSource(cal);
  let events = o.events ?? null;
  if (events === null) {
    events = [];
    if (pyTruthy(pyGet(cal, "enabled"))) {
      try {
        events = await source.day(day, tz);
      } catch (e) {
        log(`  ! calendar unavailable (${errorName(e)}: ${cut(errorMessage(e), 150)}). Run \`${cmd("doctor")}\`.`);
      }
    }
  }
  let birthdayEvents = o.birthdayEvents ?? null;
  if (birthdayEvents === null) {
    birthdayEvents = [];
    if (pyTruthy(pyGet(cal, "enabled")) && pyTruthy(pyGet(cal, "contact_birthdays"))) {
      try {
        birthdayEvents = await source.events(day, addDays(day, 15), tz, "birthday");
      } catch (e) {
        log(`  ! contact birthdays unavailable (${errorName(e)})`);
      }
    }
  }
  let yesterdayEvents = o.yesterdayEvents ?? null;
  if (yesterdayEvents === null) {
    yesterdayEvents = [];
    if (pyTruthy(pyGet(cal, "enabled"))) {
      try {
        yesterdayEvents = await source.day(addDays(day, -1), tz);
      } catch {
        // yesterday's calendar only sets the mood; without it the mood is "good"
      }
    }
  }
  const fun = cfg.fun;
  const feel = yesterday(day, yesterdayEvents, o.moodLog || join(dopHome(), "mood.json"));
  const quote = pyTruthy(pyGet(fun, "quote", true))
    ? { ...quoteFor(feel.mood, day, pyGet(fun, "quote_style", "mix") as string), because: feel.because } : null;
  log(`  mood: ${feel.mood} (${feel.because || "default"})`);
  const [planned, allDay] = buildSchedule(events, tz, pyGet(cal, "skip_keywords", []) as string[], 3, day);
  log(`  calendar: ${planned.length} events, ${planned.filter((e) => e.important).length} marked important`);

  let occ = merge(fromPeople(cfg.people, day), fromCalendar(birthdayEvents, day));
  log(`  occasions: ${occ.length} in the next 15 days`);

  const fin = cfg.finance;
  let market: Record<string, unknown>[] = [];
  let flags: string[] = [];
  if (pyTruthy(pyGet(fin, "enabled"))) {
    const stocks = pyGet(fin, "stocks", []) as Stock[];
    if (o.market == null) {
      const q = stocks.length ? await getQuotes(stocks.map((s) => pyItem(s, "symbol") as string)) : { quotes: [], errors: {} };
      market = q.quotes as unknown as Record<string, unknown>[];
      for (const [s, err] of Object.entries(q.errors)) log(`  ! quote ${s}: ${err}`);
    } else {
      market = o.market;
    }
    const shares = new Map(stocks.map((s) => [(pyItem(s, "symbol") as string).toUpperCase(), pyGet(s, "shares")]));
    for (const m of market) {
      const n = shares.get(pyItem(m, "symbol") as string);
      if (pyTruthy(n)) m.shares = n;
    }
    flags = evaluate(market as never, stocks, fin as never);
    log(`  markets: ${market.length} quotes, ${flags.length} rule flag(s)`);
  }

  // 2. Write (the model's only jobs) ------------------------------------------------------------
  const news = await writeNews(cfg.model, headlines, interests, cfg.city, pyGet(cfg.news, "tone", "fun"), log);
  log(`  wrote ${(pyGet(news, "news_world", []) as unknown[]).length} international + ${(pyGet(news, "news_local", []) as unknown[]).length} local bites`);
  const schedule = await writeNotes(cfg.model, planned, log);
  const gifted = await writeGifts(cfg.model, occ, log);
  occ = gifted as never;
  const poem = await writePoem(cfg.model, day, pyGet(fun, "poem", "haiku"), {
    date: poemDate(day), city: cfg.city, weather,
    first_meeting: schedule.length ? schedule[0]!.title : null, meetings_today: schedule.length,
    birthday_today: gifted.find((x) => x.days_away === 0)?.name ?? null, yesterday_felt: feel.mood,
  });

  const draft: Record<string, unknown> = {
    date: day, reader: cfg.reader, city: cfg.city, weather,
    ...Object.fromEntries(NEWS_KEYS.map((k) => [k, pyGet(news, k)])),
    schedule, all_day: allDay, quote, poem, markets: market, market_flags: flags, occasions: gifted,
  };
  const edition = await assemble(cfg.model, draft, log);

  // 3. Render; if it spills past two pages, drop the least important news and render again
  const prefs = pyGet(cfg.puzzles, "prefer", ["chess", "riddle"]) as string[];
  const src = pyGet(cfg.puzzles, "chess_source", "builtin") as string;
  const render = () => build(edition, label(cfg.model), outDir(cfg), prefs, src);
  let result: RunResult = await render();
  while (pyTruthy(result.pages) && result.pages! > 2 && (edition.news_world.length || edition.news_local.length)) {
    if (edition.news_world.length >= edition.news_local.length) edition.news_world = edition.news_world.slice(0, -1);
    else edition.news_local = edition.news_local.slice(0, -1);
    result = await render();
  }
  log(result.pages == null ? `  rendered the page as HTML, no PDF → ${result.html_path}` : `  rendered ${pyStr(result.pages)} pages → ${result.pdf_path || result.html_path}`);

  // Keep a copy in the archive (a dated folder per day); a problem here never stops the paper
  if (o.keep !== false && archive.enabled(cfg)) {
    try {
      const kept = archive.save(editionJson(edition), result as never, label(cfg.model));
      result.archive = kept;
      log(`  kept in archive: ${kept.folder}`);
    } catch (e) {
      log(`  ! couldn't keep a copy in the archive (${errorName(e)}: ${cut(errorMessage(e), 150)})`);
    }
  }
  delete result.puzzles;

  // 4. Deliver: print, and/or open it on screen (the command line's version of "show in chat")
  const how = method(cfg);
  const doPrint = o.doPrint ?? (pyTruthy(pyGet(cfg.printer, "enabled", false)) && wantsPrint(how));
  const onScreen = o.openOnScreen ?? true;
  let show = wantsChat(how) && onScreen;
  if (doPrint && result.pdf_path) {
    const p: Record<string, unknown> = await printPdf(result.pdf_path, (pyOr(pyGet(cfg.printer, "name"), null) as string | null),
      pyTruthy(pyGet(cfg.printer, "duplex", true)));
    if (p.ok) {
      log(`  printer: ${str(p.job)}`);
    } else {
      p.hint = explainPrintError(p.error as string);
      log(`  ! printing failed: ${str(p.error)}\n    ${p.hint as string}`);
      show = onScreen; // still get today's paper
    }
    result.print = p;
  }
  if (show && result.pdf_path) {
    const opened = await openFile(result.pdf_path);
    log(`  ${opened ? "opened" : "saved"}: ${result.pdf_path}`);
  }
  log(`Done in ${pyFixed((Date.now() - t0) / 1000, 0)}s`);
  return result;
}
