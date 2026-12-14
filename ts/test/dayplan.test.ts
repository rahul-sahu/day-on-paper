// Page three, the optional plan for the day.
import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enabled, pageThree, savePreference, settings } from "../src/dayplan/index.js";
import { padded, planDay, type Task } from "../src/dayplan/plan.js";
import { checkEdition } from "../src/schema.js";

const task = (title: string, minutes: number, extra: Partial<Task> = {}): Task =>
  ({ title, minutes, priority: "should", from: "email", focus: false, note: "", ...extra });
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

describe("planDay", () => {
  const plan = planDay({
    wake: "07:00", bedtime: "23:00",
    meetings: [{ start: "10:00", end: "11:00", title: "Team sync" }, { start: "14:00", end: "14:30", title: "1:1" }],
    tasks: [task("Reply to Priya", 20), task("Write launch doc", 90, { priority: "must", focus: true }), task("Book flights", 15, { priority: "could" })],
  });

  it("never overlaps two blocks", () => {
    for (let i = 1; i < plan.blocks.length; i++) expect(plan.blocks[i]!.start).toBeGreaterThanOrEqual(plan.blocks[i - 1]!.end);
  });

  it("starts with an hour to get going and ends with a wind-down", () => {
    expect(plan.blocks[0]).toMatchObject({ kind: "routine", start: 7 * 60, end: 7 * 60 + 45 });
    expect(plan.blocks.at(-1)).toMatchObject({ kind: "winddown", end: 23 * 60 });
  });

  it("pads tasks, buffers meetings and keeps lunch, dinner and catch-up", () => {
    expect(padded(90)).toBe(115);
    expect(padded(20)).toBe(25);
    expect(plan.blocks.find((b) => b.kind === "buffer" && b.start === 11 * 60)?.end).toBe(11 * 60 + 10);
    const meals = plan.blocks.filter((b) => b.kind === "meal").map((b) => hhmm(b.start));
    expect(meals).toEqual(["12:30", "19:00"]);
    expect(plan.blocks.some((b) => b.kind === "catchup")).toBe(true);
  });

  it("puts the must, deep-work task first in the morning", () => {
    const first = plan.blocks.find((b) => b.kind === "task")!;
    expect(first.label).toBe("Write launch doc");
    expect(first.start).toBe(8 * 60);
  });

  it("adds a break after 90 minutes of work and lists what doesn't fit", () => {
    const busy = planDay({ wake: "08:00", bedtime: "22:00", meetings: [],
      tasks: [task("A", 60), task("B", 60), task("C", 60), task("Huge", 240, { priority: "must" }), task("Huger", 240), task("Hugest", 240)] });
    expect(busy.blocks.some((b) => b.kind === "break")).toBe(true);
    expect(busy.unplaced.length).toBeGreaterThan(0);
  });
});

describe("calendar holds", () => {
  const p = planDay({ wake: "07:00", bedtime: "23:00", tasks: [task("Write launch doc", 45, { focus: true })],
    meetings: [{ start: "08:00", end: "09:00", title: "Focus block" }, { start: "12:00", end: "13:00", title: "Lunch with Sam" },
      { start: "09:30", end: "10:30", title: "Review" }, { start: "10:00", end: "11:00", title: "Pricing sync" }] });

  it("uses a calendar lunch instead of adding another", () => {
    expect(p.blocks.filter((b) => b.kind === "meal" && b.start < 15 * 60).map((b) => b.label)).toEqual(["Lunch with Sam"]);
  });

  it("treats a focus block as time for tasks, and flags overlapping meetings", () => {
    expect(p.blocks.some((b) => b.label === "Focus block")).toBe(false);
    expect(p.blocks.find((b) => b.kind === "task")?.start).toBe(8 * 60);
    expect(p.warnings).toEqual(["“Review” overlaps “Pricing sync”: pick one."]);
  });
});

describe("pageThree", () => {
  const raw = { date: "2026-12-14", schedule: [{ start: "10:00", end: "11:00", title: "Team sync" }],
    day_plan: { wake: "07:00", headline: "One big doc, protect the morning.", tasks: [{ title: "Write launch doc", minutes: 90, priority: "must", focus: true }] } };
  const ed = (() => { const c = checkEdition(raw); if (!c.ok) throw new Error("bad sample"); return c.edition; })();
  afterEach(() => { delete process.env.DAYONPAPER_DAY_PLAN; });

  it("is off by default, so the paper stays two pages", () => {
    process.env.DAYONPAPER_DAY_PLAN = "0";
    expect(pageThree(raw, ed)).toBeNull();
  });

  it("renders page three when switched on", () => {
    process.env.DAYONPAPER_DAY_PLAN = "1";
    const p = pageThree(raw, ed);
    expect(p?.ok).toBe(true);
    if (p?.ok) expect(p.html).toContain("Write launch doc");
  });

  it("returns field errors for a bad day_plan", () => {
    process.env.DAYONPAPER_DAY_PLAN = "1";
    const p = pageThree({ ...raw, day_plan: { tasks: [{ title: "x", minutes: 1 }] } }, ed);
    expect(p).toMatchObject({ ok: false });
    if (p && !p.ok) expect(p.errors[0]!.field).toBe("day_plan.tasks.0.minutes");
  });
});

describe("the reader's setting", () => {
  const dir = mkdtempSync(join(tmpdir(), "dop-dayplan-"));
  const cfg = join(dir, "config.toml");
  afterEach(() => { delete process.env.DAYONPAPER_DAY_PLAN; });

  it("is off with no config, and save_day_plan_preference turns it on and off", () => {
    expect(settings(cfg)).toEqual({ enabled: false, bedtime: "23:00" });
    expect(savePreference({ enabled: true, bedtime: "22:30" }, cfg)).toMatchObject({ ok: true, day_plan: true, bedtime: "22:30" });
    expect(enabled({}, cfg)).toBe(true);
    expect(enabled({ DAYONPAPER_DAY_PLAN: "0" }, cfg)).toBe(false);
    expect(savePreference({ enabled: false }, cfg)).toMatchObject({ ok: true, day_plan: false, bedtime: "22:30" });
    expect(enabled({}, cfg)).toBe(false);
  });

  it("refuses a bad bedtime", () => {
    expect(savePreference({ enabled: true, bedtime: "11pm" }, cfg)).toMatchObject({ ok: false });
  });
});
