// The time, in one place, so tests can set it: the archive's saved_at and updated_at, and today.
export const clock = { now: (): Date => new Date() };

/** datetime.now(timezone.utc).isoformat(timespec="seconds"): "2026-12-13T07:00:00+00:00". */
export function utcSeconds(d = clock.now()): string {
  return d.toISOString().slice(0, 19) + "+00:00";
}

/** date.today(): the local calendar day as "YYYY-MM-DD". */
export function today(d = clock.now()): string {
  return `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
