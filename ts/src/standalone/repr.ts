// repr() and str() of plain values (None, bools, numbers, text, lists, dicts), as Python prints
// them: `dayonpaper printers` prints a dict, and a few messages quote a value with !r.
import { pyFloat, PyFloat } from "../render/py.js";
import { pyRepr } from "../schema.js";

export function repr(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (v === true) return "True";
  if (v === false) return "False";
  if (v instanceof PyFloat) return pyFloat(v.value);
  if (typeof v === "number") return Number.isInteger(v) && !Object.is(v, -0) ? String(v) : pyFloat(v);
  if (typeof v === "string") return pyRepr(v);
  if (Array.isArray(v)) return "[" + v.map(repr).join(", ") + "]";
  if (typeof v === "object") return "{" + Object.entries(v).map(([k, x]) => `${pyRepr(k)}: ${repr(x)}`).join(", ") + "}";
  return String(v);
}

/** str(v): text as it is, anything else as repr. */
export const str = (v: unknown) => (typeof v === "string" ? v : repr(v));
