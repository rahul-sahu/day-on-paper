// Page three (optional): the input the assistant writes for page three.
//
// Same rule as the rest of the paper: the AI writes words (task titles, a one-line headline),
// code owns the facts (every time on the page is worked out in ./plan.ts).
import { z } from "zod";
import { words } from "../schema.js";

const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/;

const Time = z.string().transform((v, ctx) => {
  if (!HHMM.test(v)) {
    ctx.addIssue({ code: "custom", message: "use 24-hour 'HH:MM', e.g. '07:15'" });
    return z.NEVER;
  }
  const [h, m] = v.split(":");
  return `${String(Number(h)).padStart(2, "0")}:${m}`;
});

const cap = (limit: number) => (v: string, ctx: z.RefinementCtx) => {
  if (v && words(v) > limit) ctx.addIssue({ code: "custom", message: `must be ${limit} words or fewer (got ${words(v)}); shorten it` });
};

export const PlanTask = z.object({
  title: z.string().min(1).superRefine(cap(8)).describe("What to do, max 8 words, e.g. 'Reply to Priya about Q1 launch'."),
  minutes: z.number().int().min(5).max(240).describe("Honest estimate of the work itself; the planner adds slack."),
  priority: z.enum(["must", "should", "could"]).default("should"),
  from: z.enum(["email", "calendar", "todo", "other"]).default("other").describe("Where the task came from."),
  focus: z.boolean().default(false).describe("True for deep work that needs a quiet block (writing, building)."),
  note: z.string().default("").superRefine(cap(14)).describe("Optional, max 14 words: the one thing to remember."),
});

export const DayPlanInput = z.object({
  wake: Time.nullable().default(null)
    .describe("When the reader got up. Leave empty to use the time the paper is made (they just woke up)."),
  bedtime: Time.nullable().default(null).describe("Leave empty to use the reader's saved bedtime (23:00 if none)."),
  headline: z.string().default("").superRefine(cap(20)).describe("One line on how to approach the day, max 20 words."),
  tasks: z.array(PlanTask).max(10).default([])
    .describe("Things to get done today: emails that need a reply or action, to-dos, prep for meetings. Max 10."),
});

export type PlanTask = z.output<typeof PlanTask>;
export type DayPlanInput = z.output<typeof DayPlanInput>;

export const SPEC_ADDENDUM = `
PAGE THREE is ON for this reader: "Plan for the Day". Add "day_plan" to the edition:
- tasks: read today's inbox (and yesterday's unanswered mail) with your own email tools and
  list what actually needs doing today: replies owed, things to send, decisions, prep for
  today's meetings. Add to-dos the reader mentioned. Up to 10, each with an HONEST estimate in
  minutes of the work itself (the planner adds the slack). priority must / should / could.
  focus: true for deep work. Never invent emails; skip newsletters and receipts.
- wake: leave empty unless the reader said when they got up; the server uses the time now.
- bedtime: leave empty; the server uses the reader's saved bedtime.
- headline: one kind, practical line on how to approach the day (max 20 words).
The server lays out the day: getting-ready time, meetings with a buffer after each, lunch,
dinner, a break every 90 minutes of work, a catch-up block, open time and a wind-down.
Do not write times for tasks yourself.
`;
