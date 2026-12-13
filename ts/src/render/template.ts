// The edition's page, ported one to one from dayonpaper/templates/edition.html.j2 as plain string
// templates (no template engine), with the context that dayonpaper/render.py's build() hands it.
//
// Every {{ value }} goes through esc(), as Jinja's autoescape does; the fonts, the icons and a
// chess board's SVG are trusted markup and go in as they are. The text between the tags, newlines
// included, is the template's own, so the output matches Python's (test/render.parity.test.ts).
import type { Edition } from "../schema.js";
import { compliment, tinyAdventure } from "./coupons.js";
import { ampm, dayBar } from "./daybar.js";
import { fontFaceCss } from "./fonts.js";
import { calendarForecast } from "./forecast.js";
import { esc } from "./html.js";
import { PyError, pyFixed, pyFloat, pyStr, pySum, strftime } from "./py.js";

/** A puzzle as dayonpaper/puzzles.py's todays_puzzles() returns it. */
export type Puzzle =
  | { kind: "chess"; title: string; prompt: string; answer: string; svg?: string; source?: string }
  | { kind: "riddle"; title: string; prompt: string; answer: string }
  | { kind: "sudoku"; title: string; prompt: string; grid: number[][]; answer_grid: number[][]; answer: string }
  | { kind: "wordsearch"; title: string; prompt: string; grid: string[][]; words: string[]; answer: string };

export interface RenderContext {
  /** Who wrote the paper, printed in the footer; build() defaults it to "unknown". */
  model_label?: string;
  /** Up to two puzzles, in the reader's order. A chess puzzle's svg is trusted markup. */
  puzzles: Puzzle[];
}

export interface Portfolio { value: number; change: number; change_pct: number }

/** render.py's _portfolio: today's value of the reader's holdings and the change since yesterday. */
export function portfolio(e: Edition): Portfolio | null {
  // Python's `if q.shares`: None and zero are out, NaN is in
  const held = e.markets.filter((q) => q.shares !== null && (Number.isNaN(q.shares) || q.shares !== 0));
  if (held.length === 0) return null;
  const value = pySum(held.map((q) => q.price * q.shares!));
  const prev = pySum(held.map((q) => {
    const base = 1 + q.change_pct / 100;
    if (base === 0) throw new PyError("ZeroDivisionError", "float division by zero");
    return (q.price / base) * q.shares!;
  }));
  // `if prev`: NaN counts as true, zero gives the int 0
  return { value, change: value - prev, change_pct: prev || Number.isNaN(prev) ? ((value - prev) / prev) * 100 : 0 };
}

/** Jinja's '%.Nf'|format(x): Python refuses None. */
function pct(x: number | null, prec: number, plus = false): string {
  if (x === null) throw new PyError("TypeError", "must be real number, not NoneType");
  return pyFixed(x, prec, { plus });
}

const each = <T>(xs: readonly T[], f: (x: T, i: number) => string): string => xs.map(f).join("");
const h = (v: unknown): string => esc(pyStr(v));

// the template's own icons and gear labels
const ICONS = {
  umbrella: '<svg viewBox="0 0 24 24"><path d="M2 12a10 10 0 0 1 20 0z" fill="#111"/><path d="M12 12v7a2 2 0 0 1-4 0" fill="none" stroke="#111" stroke-width="2" stroke-linecap="round"/></svg>',
  jacket: '<svg viewBox="0 0 24 24"><path d="M8 3l4 3 4-3 5 4-2 5h-2v9H7v-9H5L3 7z" fill="none" stroke="#111" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 6v15" stroke="#111" stroke-width="1.5"/></svg>',
  coat: '<svg viewBox="0 0 24 24"><path d="M8 3l4 3 4-3 5 4-2 5h-2v9H7v-9H5L3 7z" fill="#111"/><path d="M12 6v15" stroke="#fff" stroke-width="1.5"/></svg>',
  sunglasses: '<svg viewBox="0 0 24 24"><circle cx="7" cy="14" r="4" fill="#111"/><circle cx="17" cy="14" r="4" fill="#111"/><path d="M11 13.5h2M3.2 12.5 2 8M20.8 12.5 22 8" stroke="#111" stroke-width="1.8" stroke-linecap="round"/></svg>',
  scissors: '<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="3" fill="none" stroke="#111" stroke-width="1.8"/><circle cx="6" cy="18" r="3" fill="none" stroke="#111" stroke-width="1.8"/><path d="M8.6 7.6 20 18M8.6 16.4 20 6" stroke="#111" stroke-width="1.8" stroke-linecap="round"/></svg>',
} as const;
const LABELS = {umbrella: "Umbrella", jacket: "Jacket", coat: "Warm coat", sunglasses: "Sunglasses"} as const;

/** The whole edition as print-ready HTML, the same as Python's build() writes. */
export function renderHtml(e: Edition, ctx: RenderContext): string {
  // the same order as build() works them out, so a bad edition fails at the same step
  const bar = dayBar(e.schedule);
  const fc = calendarForecast(e.schedule);
  const important = e.schedule.filter((x) => x.important);
  const puzzles = ctx.puzzles;
  const pf = portfolio(e);
  const modelLabel = ctx.model_label ?? "unknown";
  const adventure = tinyAdventure(e.date, e.weather);
  const kind = compliment(e.date);
  const fonts = fontFaceCss();
  const w = e.weather;
  const q = e.quote;
  const news = (bites: Edition["news_world"], none: string) => bites.length ? `
  <div class="cols3">
    ${each(bites, (b) => `
    <div class="bite">
      ${b.topic ? `<div class="topic">${h(b.topic)}</div>` : ""}
      <h3>${h(b.headline)}</h3>
      <p>${h(b.summary)} <span class="src">— ${h(b.source)}</span></p>
    </div>
    `)}
  </div>
  ` : `<p class="empty">${none}</p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Day on Paper · ${h(strftime(e.date, "%A, %B %-d, %Y"))}</title>
<style>${fonts}</style>
<style>
  @page { size: Letter; margin: 0.42in 0.5in; }
  * { box-sizing: border-box; }
  body { font-family: "DOP Serif", Georgia, "Times New Roman", serif; color: #111; font-size: 9.4pt; line-height: 1.3; margin: 0; }
  .sans { font-family: "DOP Sans", "Helvetica Neue", Arial, sans-serif; }
  .page { page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  h2 { font: 700 8.6pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; text-transform: uppercase; letter-spacing: 1.2px;
       border-bottom: 1.5px solid #111; margin: 0 0 6px; padding-bottom: 2px; }
  h2 small { font-weight: 400; letter-spacing: .4px; text-transform: none; color: #555; }
  .empty { color: #666; font-style: italic; font-size: 8.6pt; margin: 0 0 8px; }
  .lines div { border-bottom: 0.6px solid #999; height: 0.3in; }

  /* masthead */
  .mast { display: flex; align-items: center; border-bottom: 3px double #111; padding-bottom: 6px; margin-bottom: 8px; }
  .mast .l, .mast .r { width: 1.95in; font: 7.8pt/1.35 "DOP Sans", "Helvetica Neue", Arial, sans-serif; }
  .mast .l { text-transform: uppercase; letter-spacing: .6px; }
  .mast .r { text-align: right; }
  .mast h1 { flex: 1; text-align: center; font-size: 38pt; margin: 0; font-weight: 700; letter-spacing: .5px; }
  .mast h1 em { font-weight: 400; }
  .wx-big { font: 700 15pt "DOP Serif", Georgia, serif; }
  .wx-sum { font-size: 8pt; }
  .gear { margin-top: 3px; }
  .gear span { display: inline-block; margin-left: 6px; font: 700 7.4pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; text-transform: uppercase; letter-spacing: .4px; }
  .gear svg { width: 13px; height: 13px; vertical-align: -2px; margin-right: 2px; }

  /* 1. gratitude */
  .grat { display: flex; gap: 18px; border-bottom: 1px solid #111; padding-bottom: 8px; margin-bottom: 10px; }
  .grat .ask { flex: 1.35; }
  .grat .q { font: italic 700 15pt/1.2 "DOP Serif", Georgia, serif; margin-bottom: 2px; }
  .grat .quote { flex: 1; border-left: 0.6px solid #aaa; padding-left: 14px; font-style: italic; font-size: 10.5pt; line-height: 1.35; align-self: center; }
  .grat .quote .by { font: 7.4pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; font-style: normal; color: #444; margin-top: 3px; }

  /* 2. your day */
  .day { display: flex; gap: 16px; border-bottom: 1px solid #111; padding-bottom: 10px; margin-bottom: 10px; }
  .fc { width: 2.25in; background: #f0f0f0; padding: 7px 9px; }
  .fc .k { font: 700 6.8pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; text-transform: uppercase; letter-spacing: 1px; color: #555; }
  .fc .cond { font: 700 14pt/1.1 "DOP Serif", Georgia, serif; margin: 2px 0 3px; }
  .fc .line { font-style: italic; font-size: 8.8pt; margin-bottom: 4px; }
  .fc .d { font: 7.8pt/1.35 "DOP Sans", "Helvetica Neue", Arial, sans-serif; margin: 2px 0; padding-left: 9px; text-indent: -9px; }
  .agenda { flex: 1; }
  .bar { position: relative; margin: 2px 0 14px; border-bottom: 0.6px solid #777; }
  .bar .blk { position: absolute; height: 9px; background: #bbb; border-right: 1px solid #fff; }
  .bar .blk.imp { background: #111; }
  .bar .tick { position: absolute; bottom: -11px; font: 6.4pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; color: #666; transform: translateX(-50%); }
  .bar .tk { position: absolute; bottom: 0; height: 3px; border-left: 0.6px solid #777; }
  table.ag { width: 100%; border-collapse: collapse; font-size: 8.6pt; }
  table.ag td { padding: 1.5px 0; vertical-align: top; }
  table.ag td.tm { width: 0.95in; font: 7.8pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; color: #444; padding-top: 2.5px; }
  table.ag tr.imp td.ti { font-weight: 700; }
  table.ag .note { font-weight: 400; font-style: italic; font-size: 8pt; color: #333; }
  table.ag .with { font: 7.2pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; color: #666; font-weight: 400; }
  .allday { font-size: 7.8pt; margin-bottom: 4px; }
  .allday span { border: 0.5px solid #555; padding: 0 4px; margin-right: 3px; }

  /* 3. news */
  .cols3 { columns: 3; column-gap: 14px; column-rule: 0.5px solid #aaa; margin-bottom: 8px; }
  .cols2 { columns: 2; column-gap: 14px; column-rule: 0.5px solid #aaa; margin-bottom: 8px; }
  .bite { break-inside: avoid; margin-bottom: 7px; }
  .bite .topic { font: 6.8pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; text-transform: uppercase; letter-spacing: .8px; color: #555; }
  .bite h3 { font-size: 10.6pt; margin: 1px 0 2px; line-height: 1.15; }
  .bite p { margin: 0; font-size: 9pt; }
  .bite .src { font-size: 7.2pt; color: #555; font-style: italic; }

  /* page 2 */
  .p2top { display: flex; gap: 16px; margin-bottom: 10px; }
  .p2l { width: 2.6in; }
  .p2r { flex: 1; }
  table.mk { width: 100%; border-collapse: collapse; font-size: 8.6pt; margin-bottom: 4px; }
  table.mk td { padding: 2px 0; border-bottom: 0.5px dotted #aaa; }
  table.mk td.n { text-align: right; font-variant-numeric: tabular-nums; }
  .up { color: #0a6b2d; } .down { color: #a3131b; }
  .note { font-size: 8pt; margin: 4px 0; }
  .flag { font-size: 8pt; margin: 3px 0; padding-left: 10px; text-indent: -10px; }
  .occ { margin-bottom: 7px; font-size: 8.6pt; }
  .occ .when { font: 700 7pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; text-transform: uppercase; letter-spacing: .6px; }
  .occ .when.today { background: #111; color: #fff; padding: 0 3px; }
  .occ .gift { font-style: italic; font-size: 8pt; color: #333; }
  .poem { margin-top: 10px; border-top: 1px solid #111; padding-top: 6px; text-align: center; }
  .poem .lines2 { font-style: italic; font-size: 10.5pt; line-height: 1.5; }
  .poem .t { font: 700 7.6pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; text-transform: uppercase; letter-spacing: .8px; margin-bottom: 3px; }
  .todo { list-style: none; margin: 0; padding: 0; }
  .todo li { border-bottom: 0.5px solid #999; height: 0.3in; position: relative; padding-left: 18px; }
  .todo li:before { content: ""; position: absolute; left: 0; bottom: 4px; width: 9px; height: 9px; border: 1px solid #333; }

  .pzrow { display: flex; gap: 18px; }
  .pz { flex: 1; }
  .pz .prompt { font: 8.4pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; margin-bottom: 4px; }
  .pz .board { text-align: center; }
  .pz .board svg { width: 2.4in; height: 2.4in; }
  .riddle { font-size: 13pt; line-height: 1.35; font-style: italic; margin: 6px 0 10px; }
  .scratch { border: 0.5px dashed #999; height: 1.2in; }
  table.sd { border-collapse: collapse; margin: 0 auto; }
  table.sd td { width: 0.25in; height: 0.25in; border: 0.5px solid #777; text-align: center; font: 11pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; }
  table.sd tr:nth-child(3n) td { border-bottom: 2px solid #111; }
  table.sd tr:first-child td { border-top: 2px solid #111; }
  table.sd td:nth-child(3n) { border-right: 2px solid #111; }
  table.sd td:first-child { border-left: 2px solid #111; }
  table.ws { border-collapse: collapse; margin: 0 auto; }
  table.ws td { width: 0.2in; height: 0.2in; text-align: center; font: 700 9pt "DOP Mono", "Courier New", monospace; }
  .words { font-size: 7.6pt; text-align: center; margin-top: 3px; }

  /* tear-off coupons */
  .cut { position: relative; border-top: 1.2px dashed #333; margin-top: 12px; padding-top: 10px; }
  .cut .sc { position: absolute; top: -9px; left: 0; background: #fff; padding-right: 4px; }
  .cut .sc svg { width: 16px; height: 16px; }
  .coupons { display: flex; gap: 14px; }
  .coupon { flex: 1; border: 1.2px dashed #333; border-radius: 6px; padding: 8px 12px; }
  .coupon .k { font: 700 7pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; text-transform: uppercase; letter-spacing: 1.2px; }
  .coupon .big { font: italic 700 12pt/1.25 "DOP Serif", Georgia, serif; margin: 4px 0 5px; }
  .coupon .fine { font: 7.2pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; color: #444; }
  .coupon .tally span { display: inline-block; width: 11px; height: 11px; border: 0.8px solid #333; margin-right: 3px; vertical-align: -2px; }

  .answers { margin-top: 10px; border-top: 1px solid #111; padding-top: 4px; transform: rotate(180deg);
             font: 7.6pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; color: #333; }
  .foot { font-size: 6.6pt; color: #888; text-align: center; margin-top: 4px; font-family: "DOP Sans", "Helvetica Neue", Arial, sans-serif; }
</style>
</head>
<body>




<section class="page">
  <div class="mast">
    <div class="l">${h(strftime(e.date, "%A"))}<br>${h(strftime(e.date, "%B %-d, %Y"))}<br>
      ${e.reader ? `Edition for ${h(e.reader)}` : ""}${e.city ? `<br>${h(e.city)}` : ""}</div>
    <h1>Day <em>on</em> Paper</h1>
    <div class="r">
      ${w && w.high !== null ? `
        <div class="wx-big">${h(pct(w.high, 0))}° <span style="font-weight:400;font-size:11pt">/ ${h(pct(w.low, 0))}°</span></div>
        <div class="wx-sum">${h(w.summary)}${w.rain_pct ? ` · ${h(w.rain_pct)}% rain` : ""}</div>
        ${w.gear.length ? `<div class="gear">${each(w.gear, (g) => `<span>${ICONS[g]}${h(LABELS[g])}</span>`)}</div>` : ""}
      ` : w ? `<div class="wx-sum">${h(w.summary)}</div>` : ""}
    </div>
  </div>

  <div class="grat">
    <div class="ask">
      <div class="q">What are you grateful for today?</div>
      <div class="lines"><div></div><div></div><div></div></div>
    </div>
    ${q ? `
    <div class="quote">“${h(q.text)}”
      <div class="by">${h(q.author)}${q.work ? `, <i>${h(q.work)}</i>` : ""}${q.because ? `<br>${h(q.because)}` : ""}</div>
    </div>
    ` : ""}
  </div>

  <h2>Your Day <small>· ${h(e.schedule.length)} event${e.schedule.length === 1 ? "" : "s"}${important.length ? " · ★ = important" : ""}</small></h2>
  <div class="day">
    <div class="fc">
      <div class="k">Calendar forecast</div>
      <div class="cond">${h(fc.condition)}</div>
      <div class="line">${h(fc.line)}</div>
      ${each(fc.details, (d) => `<div class="d">▸ ${h(d)}</div>`)}
    </div>
    <div class="agenda">
      ${e.all_day.length ? `<div class="allday sans">All day: ${each(e.all_day, (a) => `<span>${h(a)}</span>`)}</div>` : ""}
      ${bar.blocks.length ? `
      <div class="bar" style="height: ${h(4 + 11 * bar.lanes)}px">
        ${each(bar.ticks, (t) => `<div class="tk" style="left: ${h(pyFloat(t.left))}%"></div><div class="tick" style="left: ${h(pyFloat(t.left))}%">${h(t.label)}</div>`)}
        ${each(bar.blocks, (b) => b.lane < 3 ? `<div class="blk${b.e.important ? " imp" : ""}" style="left: ${h(pyFloat(b.left))}%; width: ${h(pyFloat(b.width))}%; top: ${h(2 + 11 * b.lane)}px"></div>` : "")}
      </div>
      <table class="ag">
        ${each(e.schedule, (x) => `
        <tr class="${x.important ? "imp" : ""}">
          <td class="tm">${h(ampm(x.start))}–${h(ampm(x.end))}</td>
          <td class="ti">${x.important ? "★ " : ""}${h(x.title)}${x.important && x.with.length ? ` <span class="with">· ${h(x.with.join(", "))}</span>` : ""}
            ${x.note ? `<br><span class="note">${h(x.note)}</span>` : ""}</td>
        </tr>
        `)}
      </table>
      ` : `<p class="empty">Nothing on the calendar. The day is yours.</p>`}
    </div>
  </div>

  <h2>International</h2>
  ${news(e.news_world, "No international news gathered today.")}

  <h2>Local${e.city ? ` <small>· ${h(e.city)}</small>` : ""}</h2>
  ${news(e.news_local, "No local news gathered today.")}
</section>


<section class="page">
  <div class="p2top">
    <div class="p2l">
      <h2>Birthdays &amp; Anniversaries</h2>
      ${e.occasions.length ? each(e.occasions, (o) => `
      <div class="occ">
        <span class="when${o.days_away === 0 ? " today" : ""}">${h(o.when)}</span>
        ${o.days_away > 0 ? `<span class="sans" style="font-size:7pt;color:#666"> · in ${h(o.days_away)} day${o.days_away === 1 ? "" : "s"}</span>` : ""}<br>
        <b>${h(o.name)}</b> — ${h(o.kind)}${o.detail ? `, ${h(o.detail)}` : ""}
        ${o.gift_idea ? `<div class="gift">Gift idea: ${h(o.gift_idea)}</div>
        ` : o.days_away > 0 ? `<div class="gift">Time to pick a gift.</div>` : ""}
      </div>
      `) : `<p class="empty">None in the next 15 days.</p>`}

      ${e.markets.length ? `
      <h2 style="margin-top:8px">Today's Market</h2>
      <table class="mk">
        ${each(e.markets, (m) => `
        <tr><td><b>${h(m.symbol)}</b></td><td class="n">${h(pct(m.price, 2))}</td>
            <td class="n ${m.change_pct >= 0 ? "up" : "down"}">${h(pct(m.change_pct, 2, true))}%</td></tr>
        `)}
      </table>
      ${pf ? `<p class="note sans">Your holdings: <b>$${h(pyFixed(pf.value, 0, { commas: true }))}</b>
        <span class="${pf.change >= 0 ? "up" : "down"}">(${h(pct(pf.change_pct, 2, true))}%)</span></p>` : ""}
      ${each(e.market_flags, (f) => `<p class="flag sans">▸ ${h(f)}</p>`)}
      ` : ""}

      ${e.poem ? `
      <div class="poem">
        <div class="t">${h(e.poem.title || (e.poem.kind === "haiku" ? "Haiku of the day" : "Poem of the day"))}</div>
        <div class="lines2">${each(e.poem.lines, (l) => `${h(l)}<br>`)}</div>
      </div>
      ` : ""}
    </div>

    <div class="p2r">
      <h2>To Do</h2>
      <ul class="todo">${"<li></li>".repeat(10)}</ul>
    </div>
  </div>

  <h2>Puzzles</h2>
  <div class="pzrow">
    ${each(puzzles, (p) => `
    <div class="pz">
      <div class="prompt"><b>${h(p.title)}.</b> ${p.kind !== "riddle" ? h(p.prompt) : ""}</div>
      ${p.kind === "chess" ? `<div class="board">${p.svg ?? ""}</div>
      ` : p.kind === "riddle" ? `<div class="riddle">“${h(p.prompt)}”</div><div class="scratch"></div>
      ` : p.kind === "sudoku" ? `
        <table class="sd">${each(p.grid, (row) => `<tr>${each(row, (n) => `<td>${n ? h(n) : ""}</td>`)}</tr>`)}</table>
      ` : p.kind === "wordsearch" ? `
        <table class="ws">${each(p.grid, (row) => `<tr>${each(row, (ch) => `<td>${h(ch)}</td>`)}</tr>`)}</table>
        <div class="words sans">${h(p.words.join(" · "))}</div>
      ` : ""}
    </div>
    `)}
  </div>

  <div class="cut">
    <div class="sc">${ICONS.scissors}</div>
    <div class="coupons">
      <div class="coupon">
        <div class="k">Tiny adventure · valid today only</div>
        <div class="big">${h(adventure)}</div>
        <div class="fine">Done it? Tick here ☐ and tell someone about it.</div>
      </div>
      <div class="coupon">
        <div class="k">Compliment coupon · pass it on</div>
        <div class="big">“${h(kind)}”</div>
        <div class="fine">Give this to someone who deserves it. They pass it to the next person.
          <span class="tally">Passed on: <span></span><span></span><span></span><span></span><span></span></span></div>
      </div>
    </div>
  </div>

  <div class="answers">
    <b>Answers</b> ·
    ${each(puzzles, (p, i) => `<b>${h(p.title)}:</b> ${p.kind === "sudoku" ? p.answer_grid.map((row) => h(row.map(pyStr).join(""))).join("/") : h(p.answer)}${i < puzzles.length - 1 ? " &nbsp;·&nbsp; " : ""}`)}
  </div>
  <div class="foot">Day on Paper · written by ${h(modelLabel)} · forecast, prices, puzzles and schedule are computed, not written by AI</div>
</section>

</body>
</html>`;
}
