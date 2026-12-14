// Page three (optional): page three's HTML. It sits inside the edition's page, so it reuses the
// paper's fonts and its h2 style, and adds its own classes under .p3.
import { esc } from "../render/html.js";
import type { DayPlan, Kind } from "./plan.js";

const t = (m: number) => {
  const d = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(d / 60), mm = d % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, "0")}${h < 12 ? "a" : "p"}`;
};
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`);

const MARK: Record<Kind, string> = {
  routine: "○", meeting: "■", buffer: "·", task: "☐", break: "~", meal: "◆", catchup: "↺", open: "", winddown: "☾",
};
const FROM: Record<string, string> = { email: "email", calendar: "calendar", todo: "to-do", other: "" };

export const CSS = `
  /* page three: plan for the day */
  .p3head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 3px double #111; padding-bottom: 4px; margin-bottom: 8px; }
  .p3head .t { font: 700 22pt "DOP Serif", Georgia, serif; }
  .p3head .t em { font-weight: 400; }
  .p3head .tag { font: 700 6.8pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; text-transform: uppercase; letter-spacing: 1px; border: 0.8px solid #111; padding: 1px 5px; }
  .p3lead { font: italic 11.5pt/1.3 "DOP Serif", Georgia, serif; margin: 0 0 8px; }
  .p3 { display: flex; gap: 16px; }
  .p3 .tl { flex: 1; }
  .p3 .side { width: 2.35in; }
  table.pl { width: 100%; border-collapse: collapse; font-size: 8.8pt; }
  table.pl td { padding: 2.4px 0; vertical-align: top; border-bottom: 0.4px dotted #bbb; }
  table.pl td.tm { width: 0.92in; font: 7.8pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; color: #444; padding-top: 3.4px; }
  table.pl td.mk { width: 0.2in; text-align: center; font: 9pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; }
  table.pl td.ln { width: 0.42in; text-align: right; font: 7pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; color: #777; padding-top: 3.6px; }
  table.pl tr.meeting td.lb, table.pl tr.task td.lb { font-weight: 700; }
  table.pl tr.task.could td.lb { font-weight: 400; }
  table.pl tr.buffer td, table.pl tr.break td, table.pl tr.open td { color: #666; }
  table.pl tr.buffer td.lb, table.pl tr.break td.lb { font-size: 7.8pt; font-style: italic; }
  table.pl tr.open td.lb { font-style: italic; }
  table.pl tr.meal td, table.pl tr.winddown td, table.pl tr.catchup td { background: #f0f0f0; }
  table.pl .sub { font: 400 7.2pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; color: #666; }
  table.pl .nt { font-weight: 400; font-style: italic; font-size: 7.8pt; color: #333; }
  .side .box { margin-bottom: 10px; font-size: 8.2pt; }
  .side .rule { padding-left: 10px; text-indent: -10px; margin: 2px 0; font: 7.6pt/1.35 "DOP Sans", "Helvetica Neue", Arial, sans-serif; }
  .side .num { display: flex; justify-content: space-between; font: 8pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; border-bottom: 0.4px dotted #bbb; padding: 2px 0; }
  .side .warn { font: 700 7.6pt "DOP Sans", "Helvetica Neue", Arial, sans-serif; margin: 2px 0; }
  .side ul.nofit { margin: 0; padding-left: 12px; }
  .side ul.nofit li { margin: 2px 0; }
  .p3 .lines div { border-bottom: 0.6px solid #999; height: 0.28in; }
`;

export function renderPageThree(plan: DayPlan, headline: string): string {
  const rows = plan.blocks.map((b) => {
    const sub = [b.from && FROM[b.from], b.priority && b.priority !== "should" ? b.priority : ""].filter(Boolean).join(" · ");
    return `
        <tr class="${b.kind}${b.priority ? ` ${b.priority}` : ""}">
          <td class="tm">${t(b.start)}–${t(b.end)}</td>
          <td class="mk">${MARK[b.kind]}</td>
          <td class="lb">${esc(b.label)}${b.kind === "meeting" && b.note ? " ★" : ""}${sub ? ` <span class="sub">· ${esc(sub)}</span>` : ""}${
            b.kind === "task" && b.note ? `<br><span class="nt">${esc(b.note)}</span>` : ""}</td>
          <td class="ln">${dur(b.end - b.start)}</td>
        </tr>`;
  }).join("");

  const nofit = plan.unplaced.length ? `
      <div class="box">
        <h2>Didn't fit today</h2>
        <ul class="nofit">${plan.unplaced.map((x) => `<li>${esc(x.title)} <span class="sans" style="font-size:7pt;color:#666">· ${x.minutes}m${x.priority !== "should" ? ` · ${x.priority}` : ""}</span></li>`).join("")}</ul>
        <div class="rule">▸ Use open time, or move to tomorrow.</div>
      </div>` : "";
  const warn = plan.warnings.length ? `<div class="box">${plan.warnings.map((w) => `<div class="warn">! ${esc(w)}</div>`).join("")}</div>` : "";

  return `
<section class="page">
  <div class="p3head">
    <div class="t">Plan <em>for the</em> Day</div>
    <div class="tag">Page three · your plan</div>
  </div>
  ${headline ? `<p class="p3lead">${esc(headline)}</p>` : ""}
  <div class="p3">
    <div class="tl">
      <h2>A practical day <small>· up at ${t(plan.wake)}, lights out ${t(plan.bedtime)}</small></h2>
      <table class="pl">${rows}
      </table>
    </div>
    <div class="side">
      ${warn}
      <div class="box">
        <h2>The day in numbers</h2>
        <div class="num"><span>Task work, with slack</span><b>${dur(plan.totals.tasks)}</b></div>
        <div class="num"><span>Meetings</span><b>${dur(plan.totals.meetings)}</b></div>
        <div class="num"><span>Breathing room</span><b>${dur(plan.totals.breathing)}</b></div>
      </div>
      ${nofit}
      <div class="box">
        <h2>How it's built</h2>
        <div class="rule">▸ An hour to get going after you wake.</div>
        <div class="rule">▸ Every task padded 25%: things run over.</div>
        <div class="rule">▸ 10 minutes after each meeting.</div>
        <div class="rule">▸ A break after every 90 minutes of work.</div>
        <div class="rule">▸ Lunch, dinner and a catch-up block kept free.</div>
        <div class="rule">▸ Musts first; deep work in the morning.</div>
      </div>
      <div class="box">
        <h2>Tonight: how did it go?</h2>
        <div class="rule">What ran over? What did you skip?</div>
        <div class="lines"><div></div><div></div><div></div><div></div></div>
      </div>
    </div>
  </div>
  <div class="foot">Day on Paper · page three · every time on it is computed from your wake-up time, calendar and task estimates, not written by AI</div>
</section>
`;
}
