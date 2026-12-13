// Jinja's autoescape, which is markupsafe.escape: the same five characters, the same entities.

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&#34;", "'": "&#39;" };

/** markupsafe.escape(str(v)) for a string; numbers and the like go through py.ts's pyStr first. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ENTITIES[c]!);
}
