// Just enough of Python's xml.etree.ElementTree (fromstring, findall(".//tag"), findtext) to read
// news feeds the way dayonpaper/sources.py does, with expat's rules on what is well formed: a feed
// that Python refuses is refused here too, so it lands in the same `errors`.
//
// Tags use ElementTree's {namespace}name spelling. An element's text is what comes before its
// first child, as in ElementTree; comments and processing instructions are dropped.

export interface Element {
  tag: string;
  text: string | null;
  children: Element[];
}

/** ElementTree.ParseError; the message says where, but not in expat's words. */
export class ParseError extends Error {
  override name = "ParseError";
}

const XML_NS = "http://www.w3.org/XML/1998/namespace";
const PREDEFINED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const NAME = /^[A-Za-z_:À-ÖØ-öø-˿Ͱ-ͽͿ-῿‌-‍⁰-↏Ⰰ-⿯、-퟿豈-﷏ﷰ-�\u{10000}-\u{EFFFF}][A-Za-z0-9_:.\-·À-ÖØ-öø-ͽͿ-῿‌-‍‿-⁀⁰-↏Ⰰ-⿯、-퟿豈-﷏ﷰ-�\u{10000}-\u{EFFFF}]*/u;
// characters XML 1.0 allows anywhere in a document
const BAD_CHAR = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/u;

/** ET.fromstring: the root element, or ParseError. */
export function fromstring(input: string): Element {
  const s0 = input.startsWith("﻿") ? input.slice(1) : input;
  const s = s0.replace(/\r\n?/g, "\n");
  let pos = 0;
  let line = 1, lineStart = 0;
  const where = () => {
    for (let i = lineStart; i < pos && i < s.length; i++) if (s[i] === "\n") { line++; lineStart = i + 1; }
    return `line ${line}, column ${pos - lineStart}`;
  };
  const fail = (what: string): never => { throw new ParseError(`${what}: ${where()}`); };
  // expat refuses a character XML doesn't allow wherever it is
  const bad = BAD_CHAR.exec(s);
  if (bad) {
    pos = bad.index;
    fail("not well-formed (invalid token)");
  }
  const entities: Record<string, string> = {};

  const at = (t: string) => s.startsWith(t, pos);
  const skipSpace = () => { while (pos < s.length && " \t\n".includes(s[pos]!)) pos++; };
  const name = (): string => {
    const m = NAME.exec(s.slice(pos, pos + 1000));
    if (!m) return fail("not well-formed (invalid token)");
    pos += m[0].length;
    return m[0];
  };

  /** Text with its references replaced; in an attribute, tabs and newlines become spaces. */
  // `base` is where `raw` starts in the document, so an error points at the reference, as expat's do
  const decode = (raw: string, inAttr: boolean, base = -1): string => (inAttr ? raw.replace(/[\t\n]/g, " ") : raw).replace(/&([^;&<]*);|&/g, (whole, ref: string | undefined, offset: number) => {
    if (base >= 0) pos = base + offset;
    if (ref === undefined) return fail("not well-formed (invalid token)");
    if (ref.startsWith("#")) {
      const n = /^#x[0-9a-fA-F]+$/.test(ref) ? parseInt(ref.slice(2), 16) : /^#[0-9]+$/.test(ref) ? parseInt(ref.slice(1), 10) : NaN;
      if (Number.isNaN(n)) return fail("not well-formed (invalid token)");
      const ch = n <= 0x10ffff ? String.fromCodePoint(n) : "\0";
      if (BAD_CHAR.test(ch) || (n >= 0xd800 && n <= 0xdfff)) return fail("reference to invalid character number");
      return ch;
    }
    if (ref in PREDEFINED) return PREDEFINED[ref]!;
    if (Object.prototype.hasOwnProperty.call(entities, ref)) return entities[ref]!;
    void whole;
    return fail("undefined entity");
  });

  const skipComment = () => {
    const end = s.indexOf("-->", pos + 4);
    if (end < 0) fail("unclosed token");
    pos = end + 3;
  };
  const skipPi = () => {
    pos += 2;
    const target = name();
    if (target.toLowerCase() === "xml") fail("XML or text declaration not at start of entity");
    const end = s.indexOf("?>", pos);
    if (end < 0) fail("unclosed token");
    pos = end + 2;
  };
  const doctype = () => {
    pos += 9;
    let depth = 0;
    while (pos < s.length) {
      const c = s[pos]!;
      if (c === '"' || c === "'") {
        const end = s.indexOf(c, pos + 1);
        if (end < 0) fail("unclosed token");
        pos = end + 1;
        continue;
      }
      if (c === "[") depth++;
      else if (c === "]") depth--;
      else if (depth > 0 && s.startsWith("<!ENTITY", pos)) {
        // a general entity with a plain value, which expat expands: <!ENTITY name "value">
        const m = /^<!ENTITY\s+([^\s%"']+)\s+(?:"([^"]*)"|'([^']*)')\s*>/.exec(s.slice(pos));
        if (m && !(m[1]! in entities)) entities[m[1]!] = decode(m[2] ?? m[3] ?? "", false);
      } else if (depth > 0 && s.startsWith("<!--", pos)) {
        skipComment();
        continue;
      } else if (c === ">" && depth === 0) {
        pos++;
        return;
      }
      pos++;
    }
    fail("unclosed token");
  };

  // ---- the prolog
  if (at("<?xml") && /^<\?xml[\s?]/.test(s.slice(pos, pos + 6))) {
    const end = s.indexOf("?>", pos);
    if (end < 0) fail("unclosed token");
    pos = end + 2;
  }
  let seenDoctype = false;
  for (;;) {
    skipSpace();
    if (at("<!--")) skipComment();
    else if (at("<?")) skipPi();
    else if (at("<!DOCTYPE")) {
      if (seenDoctype) fail("syntax error");
      seenDoctype = true;
      doctype();
    } else break;
  }
  if (pos >= s.length) fail("no element found");
  if (!at("<")) fail("syntax error");

  // ---- elements
  type Open = { el: Element; qname: string; ns: Record<string, string>; data: string[]; hasChild: boolean };
  const stack: Open[] = [];
  let root: Element | null = null;
  const resolve = (qname: string, ns: Record<string, string>, isAttr: boolean): string => {
    const i = qname.indexOf(":");
    if (i < 0) {
      if (isAttr || !ns[""]) return qname;
      return `{${ns[""]}}${qname}`;
    }
    const prefix = qname.slice(0, i), local = qname.slice(i + 1);
    if (prefix === "xml") return `{${XML_NS}}${local}`;
    if (!(prefix in ns) || !ns[prefix]) return fail("unbound prefix");
    return `{${ns[prefix]}}${local}`;
  };
  const flush = (o: Open) => {
    if (!o.hasChild && o.data.length) o.el.text = o.data.join("");
    o.data = [];
  };

  while (pos < s.length) {
    const top = stack[stack.length - 1];
    if (!top) {
      // after the root element: only space, comments and processing instructions
      skipSpace();
      if (pos >= s.length) break;
      if (at("<!--")) { skipComment(); continue; }
      if (at("<?")) { skipPi(); continue; }
      if (root) fail("junk after document element");
    }
    if (at("<!--")) { skipComment(); continue; }
    if (at("<![CDATA[")) {
      const end = s.indexOf("]]>", pos + 9);
      if (end < 0) fail("unclosed CDATA section");
      top!.data.push(s.slice(pos + 9, end));
      pos = end + 3;
      continue;
    }
    if (at("<?")) { skipPi(); continue; }
    if (at("<!")) fail("syntax error");
    if (at("</")) {
      const start = pos;
      pos += 2;
      const qn = name();
      skipSpace();
      if (s[pos] !== ">") fail("not well-formed (invalid token)");
      pos++;
      const o = stack.pop()!;
      if (o.qname !== qn) {
        pos = start + 2; // expat points at the name
        fail("mismatched tag");
      }
      flush(o);
      continue;
    }
    if (at("<")) {
      pos++;
      const qn = name();
      const attrs: [string, string][] = [];
      for (;;) {
        const before = pos;
        skipSpace();
        if (at("/>") || at(">")) break;
        if (pos === before) fail("not well-formed (invalid token)");
        const nameAt = pos;
        const an = name();
        skipSpace();
        if (s[pos] !== "=") fail("not well-formed (invalid token)");
        pos++;
        skipSpace();
        const q = s[pos];
        if (q !== '"' && q !== "'") fail("not well-formed (invalid token)");
        const end = s.indexOf(q!, pos + 1);
        if (end < 0) fail("unclosed token");
        const raw = s.slice(pos + 1, end);
        if (raw.includes("<")) fail("not well-formed (invalid token)");
        if (attrs.some(([n]) => n === an)) {
          pos = nameAt;
          fail("duplicate attribute");
        }
        attrs.push([an, decode(raw, true, pos + 1)]);
        pos = end + 1;
      }
      const ns = { ...(top ? top.ns : {}) };
      for (const [an, v] of attrs) {
        if (an === "xmlns") ns[""] = v;
        else if (an.startsWith("xmlns:")) {
          if (!v) fail("unbound prefix");
          ns[an.slice(6)] = v;
        }
      }
      for (const [an] of attrs) if (an !== "xmlns" && !an.startsWith("xmlns:")) resolve(an, ns, true);
      const el: Element = { tag: resolve(qn, ns, false), text: null, children: [] };
      if (top) {
        flush(top);
        top.hasChild = true;
        top.el.children.push(el);
      } else {
        root = el;
      }
      if (at("/>")) { pos += 2; continue; }
      pos++;
      stack.push({ el, qname: qn, ns, data: [], hasChild: false });
      continue;
    }
    // character data, up to the next markup
    let end = s.indexOf("<", pos);
    if (end < 0) end = s.length;
    const raw = s.slice(pos, end);
    if (raw.includes("]]>")) fail("not well-formed (invalid token)");
    const text = decode(raw, false, pos);
    // text after a child is that child's tail, which nothing here reads
    if (!top!.hasChild) top!.data.push(text);
    pos = end;
  }
  if (stack.length) fail("no element found");
  if (!root) fail("no element found");
  return root!;
}

// ---- finding ---------------------------------------------------------------------------------------

function* descendants(el: Element): Generator<Element> {
  for (const c of el.children) {
    yield c;
    yield* descendants(c);
  }
}

/** findall(".//tag"): every element below `el` with that tag, in document order. */
export function findAllBelow(el: Element, tag: string): Element[] {
  return [...descendants(el)].filter((e) => e.tag === tag);
}

/** find("a/b/c") with plain child steps (a leading "./" is allowed). */
export function find(el: Element, path: string): Element | null {
  // split at the slashes between steps, not those inside a {namespace}
  const steps = path.replace(/^\.\//, "").match(/(?:\{[^}]*\}|[^/])+/g) ?? [];
  let level: Element[] = [el];
  for (const step of steps) level = level.flatMap((e) => e.children.filter((c) => c.tag === step));
  return level[0] ?? null;
}

/** findtext(path): the first match's text ("" when it has none), or null when nothing matches. */
export function findtext(el: Element, path: string): string | null {
  const e = find(el, path);
  return e === null ? null : (e.text ?? "");
}
