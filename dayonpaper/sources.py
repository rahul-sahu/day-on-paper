"""Data the paper needs when no assistant is around to fetch it (local mode).

All free, no API keys: RSS for news, Open-Meteo for weather.
"""
from __future__ import annotations

import html
import re
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

import httpx

UA = {"User-Agent": "Mozilla/5.0 (DayOnPaper; morning newspaper)"}

DEFAULT_WORLD_FEEDS = {
    "International": "https://feeds.bbci.co.uk/news/world/rss.xml",
    "International/US": "https://feeds.npr.org/1001/rss.xml",
    "International/Business": "https://feeds.bbci.co.uk/news/business/rss.xml",
    "International/Tech": "https://feeds.arstechnica.com/arstechnica/index",
}
DEFAULT_FEEDS = DEFAULT_WORLD_FEEDS


FUN_FEEDS = {
    "Fun/Good news": "https://www.goodnewsnetwork.org/feed/",
    "Fun/Odd news": "https://rss.upi.com/news/odd_news.rss",
    "Fun/Offbeat": "https://news.google.com/rss/search?q=offbeat+OR+quirky+OR+heartwarming+when:1d&hl=en-US&gl=US&ceid=US:en",
}


def google_news(query: str) -> str:
    """Any topic or place as an RSS feed, no API key."""
    from urllib.parse import quote_plus
    return f"https://news.google.com/rss/search?q={quote_plus(query)}+when:1d&hl=en-US&gl=US&ceid=US:en"


def build_feeds(news_cfg: dict | None, city: str | None) -> dict[str, str]:
    """Section-labelled feeds: International/*, Local/*, Interest/<topic>."""
    news_cfg = news_cfg or {}
    feeds = dict(news_cfg.get("world_feeds") or DEFAULT_WORLD_FEEDS)
    if city:
        feeds[f"Local/{city}"] = google_news(city)
    for i, url in enumerate(news_cfg.get("local_feeds") or []):
        feeds[f"Local/feed{i + 1}"] = url
    for topic in (news_cfg.get("interests") or [])[:6]:
        feeds[f"Interest/{topic}"] = google_news(topic)
    if news_cfg.get("tone", "fun") == "fun":
        feeds.update(FUN_FEEDS)
    return feeds

_TAG = re.compile(r"<[^>]+>")


def _text(s: str | None) -> str:
    return html.unescape(_TAG.sub("", s or "")).strip()


def parse_feed(xml_text: str, section: str, source: str, limit: int = 8) -> list[dict]:
    root = ET.fromstring(xml_text)
    ns = {"a": "http://www.w3.org/2005/Atom"}
    items = root.findall(".//item") or root.findall(".//a:entry", ns)
    out = []
    for it in items[:limit]:
        title = _text(it.findtext("title") or it.findtext("a:title", namespaces=ns))
        desc = _text(it.findtext("description") or it.findtext("a:summary", namespaces=ns))
        outlet = _text(it.findtext("source")) or source
        if outlet != source and title.endswith(" - " + outlet):
            title = title[: -len(" - " + outlet)]
        if desc.startswith(title):          # Google News descriptions just repeat the title
            desc = ""
        pub = it.findtext("pubDate") or it.findtext("a:updated", namespaces=ns) or ""
        try:
            pub = parsedate_to_datetime(pub).isoformat()
        except Exception:
            pass
        if title:
            out.append({"section": section, "source": outlet, "title": title,
                        "description": desc[:400], "published": pub})
    return out


def _source_name(url: str, channel_title: str | None) -> str:
    if channel_title:
        return channel_title.split(" - ")[0].split(":")[0].strip()[:30]
    return re.sub(r"^www\.|^feeds\.", "", httpx.URL(url).host)


def get_headlines(feeds: dict[str, str] | None = None, per_feed: int = 6, timeout: float = 10.0) -> dict:
    """Fetch recent headlines from RSS/Atom feeds. Returns {'items': [...], 'errors': {...}}."""
    from concurrent.futures import ThreadPoolExecutor
    feeds = feeds or DEFAULT_FEEDS
    items, errors = [], {}

    def one(c, section, url):
        r = c.get(url)
        r.raise_for_status()
        root = ET.fromstring(r.text)
        ch = root.findtext("./channel/title") or root.findtext("{http://www.w3.org/2005/Atom}title")
        return parse_feed(r.text, section, _source_name(url, ch), per_feed)

    # All feeds at once, so a slow site costs one timeout instead of one per feed.
    with httpx.Client(headers=UA, timeout=timeout, follow_redirects=True) as c, \
            ThreadPoolExecutor(max_workers=8) as pool:
        jobs = [(section, pool.submit(one, c, section, url)) for section, url in feeds.items()]
        for section, job in jobs:
            try:
                items += job.result()
            except Exception as e:
                errors[section] = f"{type(e).__name__}: {e}"[:200]
    return {"items": items, "errors": errors}


WMO = {0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Fog",
       51: "Drizzle", 53: "Drizzle", 55: "Drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain",
       71: "Light snow", 73: "Snow", 75: "Heavy snow", 80: "Showers", 81: "Showers", 82: "Heavy showers",
       95: "Thunderstorms", 96: "Thunderstorms", 99: "Thunderstorms"}


def format_weather(payload: dict, fahrenheit: bool = True) -> str:
    d = payload["daily"]
    unit = "°F" if fahrenheit else "°C"
    cond = WMO.get(int(d["weather_code"][0]), "Mixed")
    rain = d.get("precipitation_probability_max", [None])[0]
    s = f"{cond} · {round(d['temperature_2m_max'][0])}{unit} / {round(d['temperature_2m_min'][0])}{unit}"
    return s + (f" · {rain}% rain" if rain else "")


RAINY = {51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99}
SUNNY = {0, 1, 2}


def gear(code: int, high: float, rain_pct: int | None, uv: float | None, fahrenheit: bool = True) -> list[str]:
    """What to take with you. Rules, not a model."""
    hi_f = high if fahrenheit else high * 9 / 5 + 32
    out = []
    if (rain_pct or 0) >= 40 or code in RAINY:
        out.append("umbrella")
    if hi_f < 45:
        out.append("coat")
    elif hi_f < 62:
        out.append("jacket")
    if code in SUNNY and (uv is None or uv >= 3):
        out.append("sunglasses")
    return out


def forecast(payload: dict, fahrenheit: bool = True) -> dict:
    d = payload["daily"]
    code = int(d["weather_code"][0])
    hi, lo = round(d["temperature_2m_max"][0]), round(d["temperature_2m_min"][0])
    rain = (d.get("precipitation_probability_max") or [None])[0]
    uv = (d.get("uv_index_max") or [None])[0]
    return {"summary": WMO.get(code, "Mixed"), "high": hi, "low": lo, "unit": "F" if fahrenheit else "C",
            "rain_pct": rain, "uv": uv, "gear": gear(code, hi, rain, uv, fahrenheit)}


def get_weather(lat: float, lon: float, fahrenheit: bool = True, timeout: float = 8.0) -> dict | None:
    try:
        r = httpx.get("https://api.open-meteo.com/v1/forecast", timeout=timeout, headers=UA, params={
            "latitude": lat, "longitude": lon, "forecast_days": 1, "timezone": "auto",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max",
            "temperature_unit": "fahrenheit" if fahrenheit else "celsius"})
        r.raise_for_status()
        return forecast(r.json(), fahrenheit)
    except Exception:
        return None


def geocode(city: str, timeout: float = 8.0) -> dict | None:
    """Latitude, longitude, time zone and units for a city name, from Open-Meteo's free geocoder."""
    try:
        r = httpx.get("https://geocoding-api.open-meteo.com/v1/search", timeout=timeout, headers=UA,
                      params={"name": city.split(",")[0].strip(), "count": 1, "language": "en", "format": "json"})
        r.raise_for_status()
        hit = (r.json().get("results") or [None])[0]
    except Exception:
        return None
    if not hit:
        return None
    return {"latitude": round(hit["latitude"], 4), "longitude": round(hit["longitude"], 4),
            "timezone": hit.get("timezone") or "", "fahrenheit": hit.get("country_code") in ("US", "LR", "MM")}
