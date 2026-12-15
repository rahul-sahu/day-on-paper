// Inputs for the computer-side comparison (test/core.parity.test.ts): config edits, the archive,
// feed, weather and quote parsing on canned answers, the launchd plist, printing and delivery.
// The same list goes to Python (parity/core_py.py) and TypeScript. "<T>" is each case's folder.
import { readFileSync } from "node:fs";
import type { Canned, CoreCase } from "./core_env.js";
import { TEMPLATE } from "../src/core/config.js";

const SAMPLE = JSON.parse(readFileSync(new URL("../test/fixtures/sample_edition.json", import.meta.url), "utf-8"));
const CFG = "home/.dayonpaper/config.toml";
const F = (x: number) => ({ float: x });

// ---- config ------------------------------------------------------------------------------------------

const SMALL = `# my settings
reader = "Ada"   # that's me
city = "Paris"

[news]
interests = ["jazz", "chess"]
tone = "serious"

[[people]]
name = "Sam"
birthday = 1990-03-14

[fun] # the fun part
quote_style = "funny"
`;

function configCases(): CoreCase[] {
  const sv = (text: string, changes: Record<string, unknown>): CoreCase => ({ fn: "config.set_values", args: [text, changes] });
  return [
    { fn: "config.TEMPLATE" },
    sv(TEMPLATE, { reader: "Ada", city: "Seattle, WA", latitude: F(47.6062), longitude: F(-122.3321) }),
    sv(TEMPLATE, { "news.interests": ["football", "jazz"], "puzzles.prefer": ["sudoku"], "fun.quote_style": "funny" }),
    sv(TEMPLATE, { "delivery.method": "chat", "printer.name": "Office", "archive.enabled": false }),
    sv(TEMPLATE, { timezone: "Europe/Paris", fahrenheit: false, "finance.enabled": true }),
    sv(SMALL, { reader: "Bea", "news.tone": "fun", "fun.quote_style": "mix", "people.name": "Kim", "calendar.enabled": true }),
    sv(SMALL, { latitude: F(48.8566), longitude: F(2.3522), "news.interests": [] }),
    sv("", { reader: "A" }),
    sv("", { "a.b.c": 1, "a.b.d": [1, 2.5, "x", true] }),
    sv("# only a comment\n", { "s.k": "v" }),
    sv("x = 1 # keep me\n[s]\ny = 2   # note\n", { x: 5, "s.y": true }),
    sv("[a]\nk = 1\n[b]\nk = 2\n", { "b.k": 3, "c.k": 4, k: 0 }),
    sv("a = 1\n\n\n[s]\nz = 1\n", { b: 2 }),
    sv("a = 1\r\nb = 2\r\n\r\n[s]\r\n", { b: 3, "s.c": 4 }),
    sv('name = "x" # it\'s\nu = "a # b"\n', { name: "y", u: "c" }),
    sv("[s]\n  key   =  1\n  key2 = 2\n", { "s.key": 10 }),
    sv("[ fun ]\n[[ people ]]\n", { "fun.poem": "none", "people.likes": ["tea"] }),
    sv("k = 1\n", { ".x": 1, "k": F(47), "f": F(1e-7), "g": F(1e16), "h": F(0.1), "i": -0 }),
    sv("k = 1\n", { reader: "Zoë \"Z\" \\ back\tslash  😀" }),
    sv("k = 1\n", { "we.ird+key": 1, "a.b+c": 2 }),
    sv("k = 1\n", { x: null }),
    sv("k = 1\n", { x: { nested: 1 } }),
    { fn: "config.save_settings", args: [{ "delivery.method": "print" }] },
    { fn: "config.save_settings", args: [{ "delivery.method": "chat", "printer.name": "HP" }], files: { [CFG]: TEMPLATE } },
    { fn: "config.save_settings", args: [{ "delivery.method": "chat" }], files: { [CFG]: SMALL } },
    { fn: "config.save_settings", args: [{ "bad key": 1 }], files: { [CFG]: SMALL } },
    { fn: "config.save_settings", args: [{ "news.tone": "fun" }], files: { [CFG]: "[news]\ninterests = [\"a\",\n  \"b\"]\ntone = \"x\"\n" } },
    { fn: "config.save_profile", args: [{ reader: "Ada", city: "Seattle, WA", latitude: F(47.6062), longitude: F(-122.3321), interests: ["jazz"], puzzles: ["chess", "sudoku"], quote_style: "funny", timezone: "America/Los_Angeles", fahrenheit: true }] },
    { fn: "config.save_profile", args: [{ reader: "Ada", city: "Lyon", latitude: F(45.75), longitude: F(4.85), interests: ["cycling", "wine"], quote_style: "mix", fahrenheit: false }], files: { [CFG]: TEMPLATE } },
    { fn: "config.save_profile", args: [{ reader: "Bea", interests: ["x"], latitude: null }], files: { [CFG]: SMALL } },
    { fn: "config.save_profile", args: [{ interests: ["a", "b"] }], files: { [CFG]: "[news]\ninterests = [\"a\",\n  \"b\"]\n" } },
    { fn: "config.save_profile", args: [{}] },
    { fn: "config.load", files: { [CFG]: TEMPLATE } },
    { fn: "config.load", files: { [CFG]: SMALL } },
    { fn: "config.load", files: { [CFG]: "unknown = 1\noutput_dir = \"~/Papers\"\n[fun]\nquote = false\n[model]\nprovider = \"anthropic\"\n" } },
    { fn: "config.load", files: { [CFG]: "[[people]]\nname = \"A\"\nanniversary = 2001-06-30\n[[people]]\nname = \"B\"\n" } },
    { fn: "config.load", files: { [CFG]: "reader = \n" } },
    { fn: "config.load", files: { [CFG]: "a = 1\na = 2\n" } },
    { fn: "config.load" },
    { fn: "config.init" },
    { fn: "config.init", args: [false], files: { [CFG]: "reader = \"kept\"\n" } },
    { fn: "config.init", args: [true], files: { [CFG]: "reader = \"replaced\"\n" } },
  ];
}

// ---- archive -----------------------------------------------------------------------------------------

const ED = (date: string, extra: Record<string, unknown> = {}) => ({ date, news_world: [{ headline: `World on ${date}`, summary: "s", source: "BBC" }], ...extra });
const PZ = [{ kind: "riddle", title: "Riddle", question: "What has keys?", answer: "A piano" }];
const RES = (day: string, pdf = true, html = true) => ({
  html_path: html ? `<T>/out/dayonpaper-${day}.html` : null, pdf_path: pdf ? `<T>/out/dayonpaper-${day}.pdf` : null, pages: pdf ? 2 : null, puzzles: PZ,
});
const RENDERED = (day: string, pdf = true) => ({
  [`out/dayonpaper-${day}.html`]: `<html>${day}</html>`, ...(pdf ? { [`out/dayonpaper-${day}.pdf`]: `%PDF-1.4 ${day}` } : {}),
});
const REC = (date: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ format: 2, date, saved_at: "2026-01-01T00:00:00+00:00", app_version: "0.8.0", model: "m", pages: 2, files: { pdf: { name: "paper.pdf", bytes: 1, sha256: "0" } }, edition: ED(String(date)), puzzles: [], ...extra }, null, 2);
const OLD_ARCHIVE = {
  "out/archive/2025/2025-12-13/edition.json": REC("2025-12-13", { puzzles: undefined, format: 1 }),
  "out/archive/2025/2025-12-13/paper.pdf": "%PDF old",
  "out/archive/2026/2026-01-02/edition.json": REC("2026-01-02", { edition: { date: "2026-01-02", news_world: [], news_local: ["x", { headline: "" }, { headline: "Local lead" }] } }),
  "out/archive/2026/2026-01-03/edition.json": "{ not json",
  "out/archive/2026/2026-01-04/edition.json": REC("2026-01-04", { date: undefined }),
  "out/archive/2026/2026-01-05/edition.json": REC("2026-13-01"),
  "out/archive/2026/2026-01-06/edition.json": REC(20260106),
  "out/archive/2026/2026-01-07/edition.json": REC("2026-01-07", { files: {}, edition: null }),
  "out/archive/2026/2026-01-08/edition.json": "[1, 2]",
  "out/archive/20x6/2026-01-09/edition.json": REC("2026-01-09"),
  "out/archive/2026/2026-01-10/notes.txt": "not a record",
  "out/archive/2024/2024-02-29/edition.json": REC("2024-02-29", { files: { html: { name: "paper.html" } } }),
};

function archiveCases(): CoreCase[] {
  const day = "2026-12-13";
  return [
    { fn: "archive.enabled", args: [null] },
    { fn: "archive.enabled", args: [{ archive: { enabled: false } }] },
    { fn: "archive.enabled", args: [{ archive: { enabled: 0 } }] },
    { fn: "archive.enabled", args: [{ archive: { enabled: "no" } }] },
    { fn: "archive.enabled", args: [{ archive: {} }] },
    { fn: "archive.enabled", args: [{ archive: null }] },
    { fn: "archive.enabled", args: [{}] },
    ...["off", " No ", "0", "false", "yes", ""].map((v) => ({ fn: "archive.enabled", args: [null], env: { DAYONPAPER_ARCHIVE: v } })),
    { fn: "archive.save", args: [ED(day), RES(day), "Claude"], files: RENDERED(day) },
    { fn: "archive.save", args: [SAMPLE, RES(SAMPLE.date), "Claude Opus"], files: RENDERED(SAMPLE.date) },
    { fn: "archive.save", args: [ED(day), RES(day), ""], files: RENDERED(day, false) },
    { fn: "archive.save", args: [ED(day), RES(day, false), "x"], files: RENDERED(day) },
    { fn: "archive.save", args: [ED(day), RES(day, false, false), "x"] },
    { fn: "archive.save", args: [ED(day), RES(day), "x"] },
    { fn: "archive.save", args: [ED("20261213"), RES(day), "x"], files: RENDERED(day) },
    { fn: "archive.save", args: [ED("2026-12-32"), RES(day), "x"], files: RENDERED(day) },
    { fn: "archive.save", args: [ED(day), { ...RES(day), puzzles: null, pages: null }, "x", "<T>/elsewhere"], files: RENDERED(day) },
    { fn: "archive.save", args: [ED(day, { lead_note: "Zoë ☕   \"quoted\"" }), RES(day), "m"], files: { ...RENDERED(day), ...OLD_ARCHIVE } },
    // a re-made paper replaces the day's copy, PDF or HTML
    { fn: "archive.save", args: [ED(day), RES(day), "m"], files: { ...RENDERED(day), [`out/archive/2026/${day}/paper.html`]: "old", [`out/archive/2026/${day}/paper.html.tmp`]: "left over", [`out/archive/2026/${day}/edition.json`]: REC(day) } },
    { fn: "archive.save", args: [ED(day), RES(day), "m"], files: { ...RENDERED(day, false), [`out/archive/2026/${day}/paper.pdf`]: "old" } },
    { fn: "archive.rebuild_index", args: ["<T>/out/archive"], files: OLD_ARCHIVE },
    { fn: "archive.rebuild_index", args: ["<T>/out/archive"] },
    { fn: "archive.days", args: ["<T>/out/archive"], files: OLD_ARCHIVE },
    { fn: "archive.days", args: ["<T>/out/archive", 2026], files: OLD_ARCHIVE },
    { fn: "archive.days", args: ["<T>/out/archive", 1999], files: OLD_ARCHIVE },
    { fn: "archive.days", args: ["<T>/nothing"] },
    { fn: "archive.days", args: ["<T>/out/archive", 2025], files: { "out/archive/index.json": JSON.stringify({ format: 1, days: [{ date: "2025-01-01" }, { date: "2026-01-01" }] }) } },
    { fn: "archive.load", args: ["<T>/out/archive", "2025-12-13"], files: OLD_ARCHIVE },
    { fn: "archive.load", args: ["<T>/out/archive", "2026-01-02"], files: OLD_ARCHIVE },
    { fn: "archive.load", args: ["<T>/out/archive", "2026-01-03"], files: OLD_ARCHIVE },
    { fn: "archive.load", args: ["<T>/out/archive", "2026-02-30"], files: OLD_ARCHIVE },
    { fn: "archive.load", args: ["<T>/out/archive", "2030-01-01"], files: OLD_ARCHIVE },
  ];
}

// ---- the Python pieces the parsers lean on ------------------------------------------------------------

const ISO_DATES = ["2026-12-13", "20261213", "2026-W50-7", "2026W507", "2026-W01", "2026W01", "2020-W53-1", "2026-W53",
  "2026-12-13T00:00", "2026-12-1", "2026-02-29", "2024-02-29", "0000-01-01", "0001-01-01", "9999-12-31", "", " 2026-12-13",
  "2026-12-13 ", "2026/12/13", "2026-12", "２０２６-12-13", "2026-W00-1", "2026-W50-8", "20261313"];
const EMAIL_DATES = [
  "Sat, 13 Dec 2026 07:00:00 GMT", "Sat, 13 Dec 2026 07:00:00 +0100", "13 Dec 2026 07:00 -0530", "Sat, 13 Dec 26 07:00:00 EST",
  "Sat, 13 Dec 2026 07:00:00 UT", "Sat, 13 Dec 2026 07:00:00 Z", "Sat, 13 Dec 2026 07:00:00 -0000", "Sat, 13 Dec 2026 07:00:00",
  "Sat, 13 Dec 2026 7:5:9 PDT", "Saturday, 13-Dec-2026 07:00:00 GMT", "Dec 13 2026 07:00:00 GMT", "13 December 2026 07:00:00 +0000",
  "Sat, 13 Dec 2026 07:00:00.123 +0000", "2026-12-13T07:00:00Z", "yesterday", "", "Sat, 31 Feb 2026 07:00:00 GMT",
  "Sat, 13 Dec 2026 25:00:00 GMT", "Sat, 13 Dec 2026 07:00:60 GMT", "Sat, 13 Dec 99 07:00:00 GMT", "Sat, 13 Dec 49 07:00:00 GMT",
  "Sat, 13 Dec 2026 07:00:00 +2400", "Sat, 13 Dec 2026 07:00:00 CEST", "13 Dec 2026", "Sat 13 Dec 2026 07:00:00 GMT",
  "Sat, 13 Dec 2026 07:00:00 GMT+1", "Sat,13 Dec 2026 07:00:00 +0100",
];
const ENTITIES = ["&amp; &lt; &gt; &quot; &#39;", "caf&eacute; &copy;2026 &nbsp;x", "&#8217;&#x2019;&#X201C;", "&amp &lt3 &notit; &notin;",
  "&#0; &#x110000; &#55296; &#128; &#x81; &#65534;", "&;&#;&#x;&bogus;", "&AMP;&Aacute;&aacute", "&#9;&#10;&#13;&#1;", "plain"];

function pyBitsCases(): CoreCase[] {
  return [
    ...ISO_DATES.map((s) => ({ fn: "date.fromisoformat", args: [s] })),
    ...EMAIL_DATES.flatMap((s) => [{ fn: "email.parsedate_tz", args: [s] }, { fn: "email.parsedate_to_datetime", args: [s] }]),
    ...ENTITIES.map((s) => ({ fn: "html.unescape", args: [s] })),
    { fn: "html.entities" },
  ];
}

// ---- feeds ----------------------------------------------------------------------------------------------

const rss = (title: string | null, items: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>${title === null ? "" : `<title>${title}</title>`}<link>https://x</link>${items.join("")}</channel></rss>`;
const item = (t: string, d = "", pub = "Sat, 13 Dec 2026 07:00:00 GMT", extra = "") =>
  `<item><title>${t}</title>${d ? `<description>${d}</description>` : ""}${pub ? `<pubDate>${pub}</pubDate>` : ""}${extra}</item>`;
const atom = (title: string, entries: string[]) =>
  `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>${title}</title>${entries.join("")}</feed>`;
const entry = (t: string, s = "", u = "2026-12-13T07:00:00Z") => `<entry><title type="html">${t}</title>${s ? `<summary>${s}</summary>` : ""}<updated>${u}</updated></entry>`;

export const FEEDS: Record<string, string> = {
  bbc: rss("BBC News - World", [
    item("Talks resume in Geneva", "<p>Diplomats met again on <b>Friday</b> &amp; talked.</p>"),
    item("Storm hits coast", "<![CDATA[<p>Winds of 100&nbsp;mph</p>]]>", "Sat, 13 Dec 2026 06:00:00 +0000"),
    item("Markets &amp; money", "Markets &amp; money: a quiet day", "13 Dec 2026 05:00 EST"),
    item("", "no title, skipped"),
    item("   ", "blank title, skipped"),
    item("Tagged <i>title</i> text", "d"),
    item("Bad date", "d", "yesterday"),
    item("No date", "d", ""),
    item("Over the limit one", "d"),
    item("Over the limit two", "d"),
  ]),
  google: rss("\"jazz\" when:1d - Google News", [
    item("Jazz festival opens - The Guardian", "Jazz festival opens - The Guardian", "Fri, 12 Dec 2026 22:10:00 GMT", "<source url=\"https://theguardian.com\">The Guardian</source>"),
    item("Pianist wins prize - NPR", "<a href=\"x\">Pianist wins prize</a>&nbsp;&nbsp;<font color=\"#6f6f6f\">NPR</font>", "Fri, 12 Dec 2026 21:00:00 GMT", "<source url=\"https://npr.org\">NPR</source>"),
    item("Same outlet - BBC: News", "x", "", "<source>BBC: News</source>"),
  ]),
  nochannel: rss(null, [item("A headline", "A description that is long. ".repeat(20))]),
  atom: atom("Ars Technica: All the news", [entry("New chip &amp; more", "A &lt;b&gt;fast&lt;/b&gt; one"), entry("Second entry", "", "Sat, 13 Dec 2026 07:00:00 GMT"), entry("No summary")]),
  atomPrefixed: `<a:feed xmlns:a="http://www.w3.org/2005/Atom"><a:title>Prefixed</a:title><a:entry><a:title>P1</a:title><a:summary>S1</a:summary><a:updated>u</a:updated></a:entry></a:feed>`,
  rdf: `<?xml version="1.0"?><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/"><channel><title>RDF</title></channel><item><title>Not found</title></item></rdf:RDF>`,
  nested: `<rss><channel><title>Nested: thing</title><item><title>Top</title><item><title>Inner</title></item></item><extra><item><title>Deep</title><description>deep</description></item></extra></channel></rss>`,
  entities: `<?xml version="1.0"?><!DOCTYPE rss [<!ENTITY ndash "&#8211;">]><rss><channel><title>Ent</title><item><title>A &#8211; B &ndash; C</title><description>&amp;eacute; &amp;#8217;</description></item></channel></rss>`,
  unicode: rss("Le Monde - International", [item("Café crème à Paris 😀", "Déjà vu — ‘quotes’", "Sat, 13 Dec 2026 07:00:00 +0100")]),
  whitespace: rss("  Spaced  ", [item("\n   Title with spaces  \n", "  \n  ")]),
  broken: `<rss><channel><title>Broken</title><item><title>x</item></channel></rss>`,
  notxml: "this is not xml",
  empty: "",
  html: "<!DOCTYPE html><html><body><p>Moved</p></body></html>",
  undefinedEntity: "<rss><channel><item><title>&nbsp;</title></item></channel></rss>",
  junkAfter: "<rss><channel><item><title>x</title></item></channel></rss><rss/>",
  bom: "﻿<?xml version=\"1.0\"?><rss><channel><title>BOM</title><item><title>t</title></item></channel></rss>",
};

const W = (url: string) => `https://${url}`;

function feedCases(): CoreCase[] {
  const out: CoreCase[] = [];
  for (const [name, xml] of Object.entries(FEEDS)) {
    out.push({ fn: "sources.parse_feed", args: [xml, `S/${name}`, "Default"] });
    out.push({ fn: "sources.parse_feed", args: [xml, "S", "BBC: News", 2] });
  }
  for (const [url, title] of [["https://www.bbc.co.uk/news", null], ["https://feeds.npr.org/1001/rss.xml", null], ["https://Feeds.Example.COM:8080/x", null],
    ["https://x.org", "A - B - C"], ["https://x.org", "Ars: Tech - News"], ["https://x.org", "  " + "L".repeat(40) + "  "], ["https://x.org", ""],
    ["https://www.feeds.x.org", null], ["https://feeds.www.x.org", null]] as [string, string | null][]) {
    out.push({ fn: "sources._source_name", args: [url, title] });
  }
  for (const q of ["jazz", "Seattle, WA", "rock & roll", "café crème", "a+b/c?d=e#f", "", "~tilde*star"]) out.push({ fn: "sources.google_news", args: [q] });
  for (const [cfg, city] of [
    [null, null], [{}, "Seattle, WA"], [{ tone: "serious", interests: ["a", "b", "c", "d", "e", "f", "g"] }, "Paris"],
    [{ world_feeds: { Mine: "https://m/rss" }, local_feeds: ["https://l1", "https://l2"], tone: "fun" }, ""],
    [{ world_feeds: {}, interests: [], tone: null }, null], [{ interests: ["x"], local_feeds: null }, "Zürich"],
  ] as [unknown, unknown][]) out.push({ fn: "sources.build_feeds", args: [cfg, city] });

  const http: Record<string, Canned> = {
    [W("feeds.bbci.co.uk/news/world/rss.xml")]: { body: FEEDS.bbc! },
    [W("news.google.com/rss/search")]: { body: FEEDS.google! },
    [W("atom.example.org/feed")]: { body: FEEDS.atom! },
    [W("down.example.org/rss")]: { status: 503, body: "busy" },
    [W("gone.example.org/rss")]: { status: 404, body: "" },
    [W("slow.example.org/rss")]: { raise: "ReadTimeout" },
    [W("refused.example.org/rss")]: { raise: "ConnectError", msg: "[Errno 111] Connection refused" },
    [W("broken.example.org/rss")]: { body: FEEDS.broken! },
    [W("html.example.org/")]: { body: FEEDS.html! },
    [W("empty.example.org/rss")]: { body: "" },
    [W("nochannel.example.org/rss")]: { body: FEEDS.nochannel! },
    [W("feeds.npr.org/1001/rss.xml")]: { body: FEEDS.unicode! },
  };
  out.push({ fn: "sources.get_headlines", args: [{
    World: W("feeds.bbci.co.uk/news/world/rss.xml"), "Interest/jazz": W("news.google.com/rss/search?q=jazz+when:1d&hl=en-US&gl=US&ceid=US:en"),
    Tech: W("atom.example.org/feed"), Down: W("down.example.org/rss"), Gone: W("gone.example.org/rss"), Slow: W("slow.example.org/rss"),
    Refused: W("refused.example.org/rss"), Broken: W("broken.example.org/rss"), Html: W("html.example.org/"), Empty: W("empty.example.org/rss"),
    Nowhere: W("nowhere.example.org/rss"), NoChannel: W("nochannel.example.org/rss"),
  }], http });
  out.push({ fn: "sources.get_headlines", args: [null], http });
  out.push({ fn: "sources.get_headlines", args: [{}], http });
  out.push({ fn: "sources.get_headlines", args: [{ A: W("feeds.bbci.co.uk/news/world/rss.xml") }, 3, 2.5], http });
  return out;
}

// ---- weather and quotes -----------------------------------------------------------------------------------

const meteo = (daily: Record<string, unknown>) => ({ daily: { weather_code: [3], temperature_2m_max: [55.4], temperature_2m_min: [41.6], precipitation_probability_max: [20], uv_index_max: [2.1], ...daily } });
const PAYLOADS = [
  meteo({}), meteo({ weather_code: [0], uv_index_max: [5.5], temperature_2m_max: [72.5], temperature_2m_min: [60.5] }),
  meteo({ weather_code: [61], precipitation_probability_max: [80] }), meteo({ weather_code: [61.0], temperature_2m_max: [30], temperature_2m_min: [12] }),
  meteo({ weather_code: [77] }), meteo({ precipitation_probability_max: [null], uv_index_max: [null] }), meteo({ precipitation_probability_max: [] }),
  { daily: { weather_code: [1], temperature_2m_max: [10.5], temperature_2m_min: [-3.5] } }, meteo({ precipitation_probability_max: [0] }),
  meteo({ weather_code: [2], uv_index_max: [2.9] }), meteo({ weather_code: [2], uv_index_max: [3] }), meteo({ temperature_2m_max: [44.5] }),
  meteo({ temperature_2m_max: [61.5] }), meteo({ temperature_2m_max: [-0.4] }), meteo({ weather_code: ["3"] }), meteo({ weather_code: [null] }),
  meteo({ temperature_2m_max: [null] }), meteo({ precipitation_probability_max: ["40"] }), meteo({ precipitation_probability_max: [39.9] }),
  { daily: {} }, {}, meteo({ weather_code: [] }), meteo({ precipitation_probability_max: null }),
];

function weatherCases(): CoreCase[] {
  const out: CoreCase[] = [];
  for (const p of PAYLOADS) for (const f of [true, false]) {
    out.push({ fn: "sources.forecast", args: [p, f] });
    out.push({ fn: "sources.format_weather", args: [p, f] });
  }
  for (const [code, high, rain, uv, f] of [[0, 70, null, null, true], [0, 70, 0, 2.9, true], [61, 70, 10, 9, true], [3, 44.9, 40, 1, true],
    [3, 45, 39, null, true], [3, 61.9, null, null, true], [3, 62, null, null, true], [2, 7, null, 4, false], [2, 16.6, null, 4, false],
    [2, 16.7, null, 4, false], [95, -10, 100, 0, false], [1, 50, 40.0, 3.0, true]] as [number, number, unknown, unknown, boolean][]) {
    out.push({ fn: "sources.gear", args: [code, high, rain, uv, f] });
  }
  const FORECAST = W("api.open-meteo.com/v1/forecast");
  const GEO = W("geocoding-api.open-meteo.com/v1/search");
  const weather = (http: Canned, lat: unknown = F(47.6062), lon: unknown = F(-122.3321), f = true): CoreCase =>
    ({ fn: "sources.get_weather", args: [lat, lon, f], http: { [FORECAST]: http } });
  out.push(weather({ body: JSON.stringify(PAYLOADS[1]) }), weather({ body: JSON.stringify(PAYLOADS[2]) }, F(48.8566), F(2.3522), false),
    weather({ body: JSON.stringify(PAYLOADS[0]) }, F(0), F(-0.5)), weather({ status: 500, body: "{}" }), weather({ body: "not json" }),
    weather({ body: "{}" }), weather({ raise: "ReadTimeout" }), weather({ body: JSON.stringify(PAYLOADS[14]) }));
  const geo = (city: string, http: Canned): CoreCase => ({ fn: "sources.geocode", args: [city], http: { [GEO]: http } });
  const hit = (h: Record<string, unknown>) => JSON.stringify({ results: [{ name: "X", latitude: 47.60621, longitude: -122.33207, timezone: "America/Los_Angeles", country_code: "US", ...h }] });
  out.push(geo("Seattle, WA", { body: hit({}) }), geo("  Paris , France", { body: hit({ latitude: 48.85341, longitude: 2.3488, timezone: "Europe/Paris", country_code: "FR" }) }),
    geo("Monrovia", { body: hit({ country_code: "LR", timezone: null }) }), geo("Nowhere", { body: "{}" }), geo("Nowhere", { body: JSON.stringify({ results: [] }) }),
    geo("Nowhere", { body: JSON.stringify({ results: null }) }), geo("Odd", { body: hit({ latitude: 47 }) }), geo("Odd", { body: hit({ latitude: null }) }),
    geo("Down", { status: 502 }), geo("São Tomé & Príncipe", { body: hit({ country_code: "ST" }) }), geo("", { body: hit({}) }));

  const Y = (s: string) => W(`query1.finance.yahoo.com/v8/finance/chart/${s}`);
  const chart = (meta: Record<string, unknown>) => JSON.stringify({ chart: { result: [{ meta }] } });
  const http: Record<string, Canned> = {
    [Y("AAPL")]: { body: chart({ regularMarketPrice: 212.5, chartPreviousClose: 210 }) },
    [Y("MSFT")]: { body: chart({ regularMarketPrice: 400, previousClose: 410.25 }) },
    [Y("ZERO")]: { body: chart({ regularMarketPrice: 5, chartPreviousClose: 0 }) },
    [Y("NOPREV")]: { body: chart({ regularMarketPrice: 9.999 }) },
    [Y("BAD")]: { status: 404, body: "{\"chart\":{\"error\":\"Not Found\"}}" },
    [Y("EMPTY")]: { body: JSON.stringify({ chart: { result: [] } }) },
    [Y("NULL")]: { body: JSON.stringify({ chart: { result: null } }) },
    [Y("TEXT")]: { body: chart({ regularMarketPrice: "12.5" }) },
    [Y("JUNK")]: { body: "<html>" },
    [Y("SLOW")]: { raise: "ReadTimeout" },
    [Y("%5EGSPC")]: { body: chart({ regularMarketPrice: 6000.123, chartPreviousClose: 5990 }) },
    [Y("BRK-B")]: { body: chart({ regularMarketPrice: 450, chartPreviousClose: 450 }) },
    [Y("BRK.B")]: { status: 429, body: "" },
  };
  for (const symbols of [["aapl", " msft ", "ZERO", "noprev"], ["BAD", "EMPTY", "NULL", "TEXT", "JUNK", "SLOW", "NOWHERE"], ["^gspc", "brk-b", "BRK.B", "", "  "],
    Array.from({ length: 15 }, (_, i) => (i % 2 ? "AAPL" : "MSFT")), []]) {
    out.push({ fn: "quotes.get_quotes", args: [symbols], http });
  }
  return out;
}

// ---- the schedule, printing and delivery --------------------------------------------------------------------

const LPSTAT = "#!/bin/sh\nprintf 'printer Office is idle.  enabled since Sat 13 Dec\\nprinter Home_Laser disabled since Fri\\n\\tPaused\\nsystem default destination: Office\\n'\n";
const LPSTAT_NONE = "#!/bin/sh\necho 'lpstat: No destinations added.' >&2\nexit 1\n";
const LP_OK = "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"$HOME/../lp-args.txt\"\necho 'request id is Office-42 (1 file(s))'\n";
const LP_FAIL = "#!/bin/sh\necho 'lp: The printer or class does not exist.' >&2\nexit 1\n";
const LP_QUIET_FAIL = "#!/bin/sh\necho '  stdout only  '\nexit 3\n";

function machineCases(): CoreCase[] {
  const out: CoreCase[] = [];
  for (const at of ["06:00", "6:00", "18:30", "23:59", "24:00", "7", "07:60", " 07:05 ", "07:5", "", "٠٧:٣٠", "007:00"]) out.push({ fn: "schedule.parse_time", args: [at] });
  out.push({ fn: "schedule.parse_time", args: [null] });
  const which = { npx: "/opt/homebrew/bin/npx", node: "/Users/ada/.nvm/versions/node/v22/bin/node" };
  for (const [exe, w, env] of [
    ["/usr/local/bin/python3", which, {}], ["/opt/homebrew/bin/python3", which, { ANTHROPIC_API_KEY: "sk-test" }],
    ["/Users/ada/.venv/bin/python", {}, { ANTHROPIC_API_KEY: "" }], ["/usr/bin/python3", { node: "/usr/bin/node" }, {}],
  ] as [string, Record<string, string>, Record<string, string>][]) {
    for (const [h, m] of [[6, 0], [23, 59]]) out.push({ fn: "schedule.plist_dict", args: [h, m, "<T>/home/.dayonpaper/logs", exe, w, env] });
  }
  const plist = (d: unknown): CoreCase => ({ fn: "plistlib.dumps", args: [d] });
  out.push(plist({ Label: "com.dayonpaper.daily", ProgramArguments: ["/usr/bin/node", "/Users/ada/.dayonpaper/app/index.js", "run"],
    StartCalendarInterval: { Hour: 6, Minute: 0 }, EnvironmentVariables: { PATH: "/usr/bin:/bin", ANTHROPIC_API_KEY: "sk & <key>" },
    StandardOutPath: "/Users/ada/DayOnPaper/logs/daily.log", StandardErrorPath: "/x/daily.err.log", RunAtLoad: false }));
  out.push(plist({ b: true, a: [], c: {}, "Zz": "crlf\r\nand\rcr", "é": "ünïcode", "-": [1, -2, [3]], " ": { y: "", x: "tab\tnew\nline" } }));
  out.push(plist({ bad: "bell\u0007" }));
  out.push({ fn: "printing.list_printers", bin: { lpstat: LPSTAT } });
  out.push({ fn: "printing.list_printers", bin: { lpstat: LPSTAT_NONE } });
  out.push({ fn: "printing.list_printers" });
  for (const [printer, duplex, copies] of [[null, true, 1], ["Office", false, 2], ["", true, 1]] as [string | null, boolean, number][]) {
    out.push({ fn: "printing.build_command", args: ["/tmp/a b.pdf", printer, duplex, copies] });
  }
  out.push({ fn: "printing.print_pdf", args: ["<T>/out/x.pdf", "Office", false], bin: { lp: LP_OK } });
  out.push({ fn: "printing.print_pdf", args: ["<T>/out/x.pdf"], bin: { lp: LP_OK } });
  out.push({ fn: "printing.print_pdf", args: ["<T>/out/x.pdf", "Nope"], bin: { lp: LP_FAIL } });
  out.push({ fn: "printing.print_pdf", args: ["<T>/out/x.pdf"], bin: { lp: LP_QUIET_FAIL } });
  out.push({ fn: "printing.print_pdf", args: ["<T>/out/x.pdf"] });
  for (const d of [null, {}, { delivery: {} }, { delivery: null }, { delivery: { method: "PRINT" } }, { delivery: { method: "fax" } },
    { delivery: { method: null } }, { delivery: { method: "Chat" } }, { delivery: { method: " both " } }]) out.push({ fn: "deliver.method", args: [d] });
  for (const e of ["lp: Error - no default destination available.", "lp: The printer or class does not exist.", "Printer NOT ACCEPTING jobs",
    "lp not found. Printing needs CUPS (built into macOS).", "lpstat: Unable to connect to server", "Forbidden", "", "something else"]) {
    out.push({ fn: "deliver.explain_print_error", args: [e] });
  }
  return out;
}

export function coreCases(): CoreCase[] {
  return [...configCases(), ...archiveCases(), ...pyBitsCases(), ...feedCases(), ...weatherCases(), ...machineCases()];
}
