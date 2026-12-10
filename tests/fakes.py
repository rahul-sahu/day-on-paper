"""Stand-ins for the outside world, so the full pipeline runs in CI.

- FakeCalendar: an MCP server speaking the same `list-events` contract as
  @cocal/google-calendar-mcp (run as a subprocess over stdio).
- FakeOllama: an HTTP server answering /api/chat like Ollama. Its first news
  answer breaks the word limits on purpose, to exercise the repair loop.
"""
from __future__ import annotations

import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

EVENTS = [
    {"id": "e1", "summary": "Q1 launch plan review", "description": "Agenda: settle pricing tier, pick launch owner.",
     "start": {"dateTime": "2026-12-10T09:30:00-08:00"}, "end": {"dateTime": "2026-12-10T10:30:00-08:00"}, "status": "confirmed",
     "attendees": [{"email": "me@acme.com", "self": True, "responseStatus": "accepted"},
                   {"email": "maya@acme.com", "displayName": "Maya"}, {"email": "dana@partner.io", "displayName": "Dana"}]},
    {"id": "e2", "summary": "Focus block", "start": {"dateTime": "2026-12-10T11:00:00-08:00"}, "end": {"dateTime": "2026-12-10T12:00:00-08:00"},
     "status": "confirmed"},
    {"id": "e3", "summary": "Vendor call", "start": {"dateTime": "2026-12-10T13:00:00-08:00"}, "end": {"dateTime": "2026-12-10T13:30:00-08:00"},
     "status": "confirmed", "attendees": [{"email": "me@acme.com", "self": True, "responseStatus": "declined"},
                                          {"email": "x@vendor.com"}]},
    {"id": "e4", "summary": "1:1 with Marcus", "start": {"dateTime": "2026-12-10T15:00:00-08:00"}, "end": {"dateTime": "2026-12-10T15:30:00-08:00"},
     "status": "confirmed", "recurringEventId": "r1",
     "attendees": [{"email": "me@acme.com", "self": True}, {"email": "marcus@acme.com", "displayName": "Marcus"}]},
    {"id": "e5", "summary": "Holiday party", "start": {"date": "2026-12-10"}, "end": {"date": "2026-12-11"}, "status": "confirmed"},
    {"id": "e6", "summary": "Team standup", "start": {"dateTime": "2026-12-10T09:00:00-08:00"}, "end": {"dateTime": "2026-12-10T09:15:00-08:00"},
     "status": "confirmed", "recurringEventId": "r2",
     "attendees": [{"email": "me@acme.com", "self": True}, {"email": "a@acme.com"}, {"email": "b@acme.com"}]},
    {"id": "e7", "summary": "Partner pricing sync", "description": "Review revised co-marketing timeline.",
     "start": {"dateTime": "2026-12-10T10:00:00-08:00"}, "end": {"dateTime": "2026-12-10T11:00:00-08:00"}, "status": "confirmed",
     "attendees": [{"email": "me@acme.com", "self": True}, {"email": "lee@partner.io", "displayName": "Lee"}]},
    {"id": "e8", "summary": "Lunch", "start": {"dateTime": "2026-12-10T12:00:00-08:00"}, "end": {"dateTime": "2026-12-10T13:00:00-08:00"}, "status": "confirmed"},
    {"id": "e9", "summary": "Interview loop debrief", "start": {"dateTime": "2026-12-10T16:30:00-08:00"}, "end": {"dateTime": "2026-12-10T17:15:00-08:00"},
     "status": "confirmed", "attendees": [{"email": "me@acme.com", "self": True}, {"email": "h1@acme.com", "displayName": "Ana"},
                                          {"email": "h2@acme.com", "displayName": "Omar"}, {"email": "h3@acme.com", "displayName": "Kim"}]},
]

YESTERDAY = [  # six hours of meetings
    {"id": f"y{i}", "summary": f"Meeting {i}", "start": {"dateTime": f"2026-12-09T{9+i:02d}:00:00-08:00"},
     "end": {"dateTime": f"2026-12-09T{10+i:02d}:00:00-08:00"}, "status": "confirmed",
     "attendees": [{"email": "me@acme.com", "self": True}, {"email": "x@acme.com"}]} for i in range(6)]

BIRTHDAY_EVENTS = [
    {"id": "b1", "summary": "Lena's birthday", "eventType": "birthday", "start": {"date": "2026-12-10"}, "end": {"date": "2026-12-11"}},
    {"id": "b2", "summary": "Theo's birthday", "eventType": "birthday", "start": {"date": "2026-12-19"}, "end": {"date": "2026-12-20"}},
]

HEADLINES = [
    {"section": s, "source": src, "title": t, "description": d, "published": ""}
    for s, src, t, d in [
        ("Local/Seattle", "The Seattle Times", "Light rail extension opens six stations this weekend", ""),
        ("Local/Seattle", "KING 5", "Seattle council approves winter shelter funding", "The council voted 7-2 to fund 300 additional beds through March."),
        ("Interest/AI", "The Verge", "Open model tops coding benchmark", "A new open-weight model beat larger rivals on a popular coding test."),
        ("Fun/Odd news", "UPI", "Otters learn to trade pebbles for snacks", "Aquarium otters figured out that handing keepers a pebble earns a fish."),
        ("International", "BBC News", "Leaders agree climate finance deal after overnight talks",
         "Negotiators reached a deal on funding for developing nations after talks ran past the deadline."),
        ("International", "BBC News", "Climate finance deal reached at summit",
         "A deal on climate finance was struck early on Thursday."),
        ("International/Business", "BBC News", "Retail sales beat holiday forecasts",
         "Retailers reported stronger than expected sales in November, led by online orders."),
        ("International/Tech", "Ars Technica", "Chipmaker unveils new open model family",
         "The company released open-weight models designed to run on personal computers."),
        ("International", "BBC News", "Telescope finds signs of water on distant moon",
         "Astronomers detected water vapour plumes in new observations."),
        ("International/US", "NPR", "Senate schedules vote on spending bill",
         "Lawmakers plan a vote before the holiday recess to avoid a shutdown."),
    ]]


def run_fake_calendar():
    from mcp.server.mcpserver import MCPServer
    srv = MCPServer(name="fake-google-calendar")

    @srv.tool(name="list-events")
    def list_events(calendarId: list[str] | str, timeMin: str = "", timeMax: str = "", timeZone: str = "") -> str:
        ev = BIRTHDAY_EVENTS if "addressbook#contacts" in str(calendarId) else (YESTERDAY if timeMin.startswith("2026-12-09") else EVENTS)
        return json.dumps({"events": ev, "totalCount": len(ev)})

    srv.run("stdio")


class _Ollama(BaseHTTPRequestHandler):
    calls = []

    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        _Ollama.calls.append(body)
        props = body["format"]["properties"]
        if "news_world" in props:
            first = sum(1 for c in _Ollama.calls if "news_world" in c["format"]["properties"]) == 1
            long = ("word " * 50) if first else "Negotiators agreed overnight to fund climate adaptation in developing nations."
            bite = lambda h, s, src, t: {"headline": h, "summary": s, "source": src, "topic": t}
            out = {"lead_note": "An open AI model tops a coding benchmark, and a climate finance deal is agreed.",
                   "news_world": [bite("Open model tops coding benchmark", "A new open-weight model beat larger rivals on a popular coding test.", "The Verge", "AI"),
                                  bite("Climate finance deal agreed overnight", long, "BBC News", "World"),
                                  bite("Otters figure out the pebble economy", "Aquarium otters learned that handing keepers a pebble earns a fish.", "UPI", "Animals"),
                                  bite("Holiday retail sales beat forecasts", "Retailers reported stronger November sales, led by online orders.", "BBC News", "Business"),
                                  bite("Senate schedules vote on spending bill", "Lawmakers plan a vote before the holiday recess to avoid a shutdown.", "NPR", "US"),
                                  bite("Telescope finds signs of water on distant moon", "Astronomers detected water vapour plumes in new observations.", "BBC News", "Science"),
                                  bite("Startup funding rebounds in fourth quarter", "Venture investment rose for the second straight quarter, driven by AI infrastructure deals and late-stage rounds.", "Reuters", "Startups"),
                                  bite("Central bank holds rates, signals patience", "Policymakers kept rates unchanged and said they would wait for more data on inflation before moving.", "Reuters", "Economy")],
                   "news_local": [bite("Light rail adds six stations this weekend", "Light rail extension opens six stations this weekend.", "The Seattle Times", "Transit"),
                                  bite("Council funds 300 winter shelter beds", "The council voted 7-2 to fund 300 additional beds through March.", "KING 5", "City"),
                                  bite("Ferry schedule cuts reversed for holidays", "State ferries will restore weekend sailings on two routes through the first week of January.", "KING 5", "Transit"),
                                  bite("Pike Place vendors report record December", "Market vendors say foot traffic is up sharply this month, helped by mild weather and cruise visitors.", "The Seattle Times", "Business")],
                   "puzzle_words": ["CLIMATE", "FINANCE", "RETAIL", "SENATE", "TELESCOPE", "MOON", "OTTERS", "RAIL"]}
        elif "lines" in props:
            out = {"title": "Rain at Ten", "lines": ["Umbrella by the door", "the launch review starts at ten", "the cat sleeps through it"]}
        elif "notes" in props:
            ids = [m["id"] for m in json.loads(body["messages"][1]["content"])]
            out = {"notes": [{"id": i, "note": "Settle the pricing tier and name a launch owner; bring the comparison table."} for i in ids]}
        else:
            names = [m["name"] for m in json.loads(body["messages"][1]["content"])]
            out = {"gifts": [{"name": n, "gift_idea": "A small herb garden kit and a new mystery novel."} for n in names]}
        data = json.dumps({"message": {"role": "assistant", "content": json.dumps(out)}}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(data)


def start_fake_ollama() -> tuple[str, HTTPServer]:
    _Ollama.calls = []
    srv = HTTPServer(("127.0.0.1", 0), _Ollama)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{srv.server_port}", srv


if __name__ == "__main__":
    run_fake_calendar()
