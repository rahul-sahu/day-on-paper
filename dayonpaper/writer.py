"""The only place a model writes anything: news bites, meeting notes, gift ideas.

Selection of meetings, prices, market flags, dates, puzzles and layout are all
done in code. The model gets small, single-purpose jobs with a JSON schema,
which is what keeps a 4B local model reliable.
"""
from __future__ import annotations

import json

from pydantic import ValidationError

from .llm import complete_json
from .schema import MAX_LOCAL, MAX_WORLD, Edition

_BITE = {"type": "object", "properties": {
    "headline": {"type": "string"}, "summary": {"type": "string"},
    "source": {"type": "string"}, "topic": {"type": "string"}},
    "required": ["headline", "summary", "source", "topic"]}

NEWS_SCHEMA = {"type": "object", "properties": {
    "lead_note": {"type": "string"},
    "news_world": {"type": "array", "maxItems": MAX_WORLD, "items": _BITE},
    "news_local": {"type": "array", "maxItems": MAX_LOCAL, "items": _BITE},
    "puzzle_words": {"type": "array", "items": {"type": "string"}, "maxItems": 12}},
    "required": ["lead_note", "news_world", "news_local", "puzzle_words"]}

NEWS_SYSTEM = f"""You are the editor of a two-page printed morning newspaper made for one reader.
Use ONLY facts in the provided items. Never add facts, numbers or quotes.
- news_world: up to {MAX_WORLD} international/national bites. news_local: up to {MAX_LOCAL} bites about the reader's city
  (only from items labelled Local). Every bite is a DIFFERENT story; merge duplicates.
- Rank by the reader's interests first, then by importance. Items labelled Interest/<topic> match an interest.
- headline: at most 10 words. summary: one or two sentences, at most 35 words. If an item has no
  description, the summary restates only what the headline says.
- source: the outlet name given. topic: a 1-2 word label, ideally one of the reader's interests.
- lead_note: one sentence, at most 25 words, on the day's biggest story for this reader.
- puzzle_words: 10 single words (4-10 letters) from your stories."""

NOTES_SCHEMA = {"type": "object", "properties": {"notes": {"type": "array", "items": {
    "type": "object", "properties": {"id": {"type": "string"}, "note": {"type": "string"}},
    "required": ["id", "note"]}}}, "required": ["notes"]}

NOTES_SYSTEM = """You prepare a busy professional for today's important meetings.
For each meeting write one note of at most 25 words: what it is for and the one thing to prepare,
using ONLY the invite details given. If there is no agenda, say so and suggest asking for one.
Never invent past discussions, decisions or names."""

GIFT_SCHEMA = {"type": "object", "properties": {"gifts": {"type": "array", "items": {
    "type": "object", "properties": {"name": {"type": "string"}, "gift_idea": {"type": "string"}},
    "required": ["name", "gift_idea"]}}}, "required": ["gifts"]}

GIFT_SYSTEM = """Suggest one thoughtful, specific gift per person, at most 14 words, based only on
what they like and the relationship. Practical and affordable unless it's a milestone. No brand names."""


def _cap(text: str, n: int) -> str:
    w = (text or "").split()
    return text if len(w) <= n else " ".join(w[:n]).rstrip(",;:") + "…"


def _demo(cfg: dict) -> bool:
    return cfg.get("provider") == "demo"


def _ask(model_cfg: dict, system: str, user: str, schema: dict, log, what: str) -> dict | None:
    """Call the model; on any failure (model down, no key, timeout, bad JSON) log it and return None,
    so the caller falls back to the no-model text and the paper still prints."""
    try:
        return complete_json(model_cfg, system, user, schema)
    except Exception as e:
        log(f"  ! model failed on {what} ({type(e).__name__}: {str(e)[:120]}); using the no-model fallback")
        return None


# ------------------------------------------------------------------- news

FUN_TONE = """
The reader wants a FUN paper. Favor delightful, quirky, surprising and uplifting stories (Fun/* and
Interest/* items: science wonders, animals, space, food, odd records, kind gestures) over heavy politics
and crime. Include at most 2 serious must-know stories. Headlines can be playful and witty, but every
fact must stay exactly as given. Never joke about tragedies."""


def write_news(model_cfg: dict, headlines: list[dict], interests: list[str], city: str | None, tone: str = "fun",
               log=print) -> dict:
    if _demo(model_cfg) or not headlines:
        return _demo_news(headlines, interests)
    items = "\n".join(f"[{i}] ({h['section']} · {h['source']}) {h['title']}" + (f" — {h['description']}" if h["description"] else "")
                      for i, h in enumerate(headlines[:60], 1))
    user = (f"Reader's city: {city or 'unknown'}\nReader's interests: {', '.join(interests) or 'general news'}\n\n"
            f"Today's items:\n{items}")
    out = _ask(model_cfg, NEWS_SYSTEM + (FUN_TONE if tone == "fun" else ""), user, NEWS_SCHEMA, log, "the news")
    return out if out is not None else _demo_news(headlines, interests)


def _demo_news(headlines, interests):
    def bite(h):
        topic = h["section"].split("/")[-1] if h["section"].startswith(("Interest/", "Fun/")) else h["section"].split("/")[-1].replace("International", "World")
        return {"headline": _cap(h["title"], 10), "summary": _cap(h["description"] or h["title"], 35),
                "source": h["source"], "topic": topic}
    seen, world, local = set(), [], []
    ranked = sorted(headlines, key=lambda h: (not h["section"].startswith(("Interest/", "Fun/")),))
    for h in ranked:
        key = h["title"].lower()[:40]
        if key in seen:
            continue
        seen.add(key)
        if h["section"].startswith("Local/") and len(local) < MAX_LOCAL:
            local.append(bite(h))
        elif not h["section"].startswith("Local/") and len(world) < MAX_WORLD:
            world.append(bite(h))
    words = [w.strip(".,:;'\"").upper() for h in headlines for w in h["title"].split()]
    words = [w for w in words if w.isalpha() and 5 <= len(w) <= 10]
    return {"lead_note": None, "news_world": world, "news_local": local, "puzzle_words": list(dict.fromkeys(words))[:10]}


# --------------------------------------------------------- meeting notes

def write_notes(model_cfg: dict, schedule: list[dict], log=print) -> list[dict]:
    important = [e for e in schedule if e["important"]]
    notes = {}
    if important and not _demo(model_cfg):
        brief = [{"id": e["id"], "time": e["start"], "title": e["title"], "with": e["with"],
                  "location": e["location"], "invite_notes": e["description"]} for e in important]
        out = _ask(model_cfg, NOTES_SYSTEM, json.dumps(brief, indent=1), NOTES_SCHEMA, log, "meeting notes") or {}
        notes = {n.get("id"): n.get("note", "") for n in out.get("notes", [])}
    result = []
    for e in schedule:  # times, titles and attendees always come from the calendar, never the model
        note = ""
        if e["important"]:
            note = notes.get(e["id"]) or (_cap(e["description"], 25) if e["description"] else "No agenda in the invite; ask for one.")
        result.append({"start": e["start"], "end": e["end"], "title": e["title"], "important": e["important"],
                       "with": e["with"], "note": note})
    return result


# -------------------------------------------------------------- occasions

def write_gifts(model_cfg: dict, occasions: list[dict], log=print) -> list[dict]:
    want = [o for o in occasions if o.get("likes")]
    ideas = {}
    if want and not _demo(model_cfg):
        brief = [{"name": o["name"], "occasion": o["kind"], "relation": o.get("relation", ""),
                  "detail": o.get("detail", ""), "likes": o["likes"]} for o in want]
        out = _ask(model_cfg, GIFT_SYSTEM, json.dumps(brief, indent=1), GIFT_SCHEMA, log, "gift ideas") or {}
        ideas = {g.get("name"): g.get("gift_idea", "") for g in out.get("gifts", [])}
    result = []
    for o in occasions:
        idea = ideas.get(o["name"]) or (f"Something around what they love: {o['likes']}." if o.get("likes") else "")
        result.append({"name": o["name"], "kind": o["kind"], "when": o["when"], "days_away": o["days_away"],
                       "detail": o.get("detail", ""), "gift_idea": _cap(idea, 14)})
    return result


# ------------------------------------------------------ assemble + repair

def _fit(d: dict) -> dict:
    """Last resort: enforce every limit in code so the paper always renders."""
    for key, n in (("news_world", MAX_WORLD), ("news_local", MAX_LOCAL)):
        d[key] = (d.get(key) or [])[:n]
        for b in d[key]:
            b["headline"], b["summary"] = _cap(b.get("headline", ""), 10), _cap(b.get("summary", ""), 35)
    for e in d.get("schedule", []):
        e["note"] = _cap(e.get("note", ""), 25)
    for o in d.get("occasions", []):
        o["gift_idea"] = _cap(o.get("gift_idea", ""), 14)
    if d.get("lead_note"):
        d["lead_note"] = _cap(d["lead_note"], 25)
    if isinstance(d.get("poem"), dict):
        d["poem"]["lines"] = [_cap(l, POEM_MAX_WORDS) for l in d["poem"].get("lines", [])]
    return d


NEWS_KEYS = ("lead_note", "news_world", "news_local", "puzzle_words")


def assemble(model_cfg: dict, draft: dict, log=print) -> Edition:
    """Validate; on failure ask the model once to fix exactly the listed fields; then fit in code."""
    try:
        return Edition.model_validate(draft)
    except ValidationError as err:
        problems = [f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in err.errors()]
        log(f"  validation: {len(problems)} issue(s); " + ("fitting" if _demo(model_cfg) else "asking model to fix"))
    news_issues = [p for p in problems if p.startswith(NEWS_KEYS)]
    if news_issues and not _demo(model_cfg):
        try:
            fix = complete_json(model_cfg, NEWS_SYSTEM,
                                "Your previous answer broke these rules:\n- " + "\n- ".join(news_issues) +
                                "\n\nPrevious answer:\n" + json.dumps({k: draft.get(k) for k in NEWS_KEYS}) +
                                "\n\nReturn the corrected JSON.", NEWS_SCHEMA)
            draft = {**draft, **{k: fix.get(k, draft.get(k)) for k in NEWS_KEYS}}
            return Edition.model_validate(draft)
        except Exception as e:
            log(f"  model fix failed ({type(e).__name__}); fitting in code")
    return Edition.model_validate(_fit(draft))


# ------------------------------------------------------------------ poem

POEM_MAX_WORDS = 10  # schema.Poem rejects longer lines

POEM_SCHEMA = {"type": "object", "properties": {
    "title": {"type": "string"}, "lines": {"type": "array", "items": {"type": "string"}, "minItems": 3, "maxItems": 6}},
    "required": ["title", "lines"]}


def syllables(line: str) -> int:
    """Rough English syllable count: good enough to catch a 4-9-6 'haiku'."""
    import re
    total = 0
    for w in re.findall(r"[a-zA-Z']+", line.lower()):
        w = w.strip("'")
        if not w:
            continue
        groups = re.findall(r"[aeiouy]+", w)
        n = len(groups)
        if w.endswith("e") and not w.endswith(("le", "ee", "ye")) and n > 1:
            n -= 1
        if w.endswith(("es", "ed")) and n > 1 and not w.endswith(("ted", "ded", "ses", "zes", "ches", "shes")):
            n -= 1
        total += max(n, 1)
    return total


def is_haiku(lines: list[str]) -> bool:
    if len(lines) != 3:
        return False
    return all(abs(syllables(l) - t) <= 1 for l, t in zip(lines, (5, 7, 5)))


def write_poem(model_cfg: dict, day, kind: str, context: dict) -> dict | None:
    """An ORIGINAL haiku or short poem about the reader's day. Falls back to a bundled original."""
    import json as _json
    from pathlib import Path
    if kind == "off":
        return None
    if not _demo(model_cfg):
        system = ("You write one ORIGINAL, playful " + ("haiku: exactly 3 lines, 5-7-5 syllables" if kind == "haiku"
                  else "poem of 4 lines, gently rhyming, at most 9 words per line") +
                  ", about the reader's day ahead. Concrete images from the details given; warm, a little funny, no clichés "
                  "like 'embrace the day'. Never quote or imitate a known poem. Title: 1-4 words.")
        for _ in range(2):
            try:
                out = complete_json(model_cfg, system, _json.dumps(context), POEM_SCHEMA)
                lines = [l.strip() for l in out.get("lines", []) if l.strip()]
                short = all(len(l.split()) <= POEM_MAX_WORDS for l in lines)
                if short and ((kind == "haiku" and is_haiku(lines)) or (kind == "poem" and 3 <= len(lines) <= 6)):
                    return {"kind": kind, "title": _cap(out.get("title", ""), 4), "lines": lines}
            except Exception:
                break
    bank = _json.loads((Path(__file__).parent / "data" / "haiku.json").read_text())
    return {"kind": "haiku", "title": "", "lines": bank[day.toordinal() % len(bank)]}
