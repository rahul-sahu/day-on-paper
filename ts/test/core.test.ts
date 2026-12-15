// Pieces of src/core that the golden suites keep only as the Python version saw them: the XML
// reader's tree, the launchd job the port writes (which runs the bundle, not Python), and HTTP errors.
import { describe, expect, it } from "vitest";
import { get, net, withParams } from "../src/core/http.js";
import { plistDict, plistXml } from "../src/core/schedule.js";
import { find, findtext, fromstring } from "../src/core/xml.js";

describe("the XML reader", () => {
  it("spells tags as ElementTree does and keeps only the text before the first child", () => {
    const root = fromstring('<feed xmlns="http://www.w3.org/2005/Atom" xmlns:m="urn:m"><title>A <b>bold</b> tail</title><m:x><![CDATA[<raw>]]></m:x></feed>');
    expect(root.tag).toBe("{http://www.w3.org/2005/Atom}feed");
    expect(findtext(root, "{http://www.w3.org/2005/Atom}title")).toBe("A ");
    expect(findtext(root, "./{urn:m}x")).toBe("<raw>");
    expect(find(root, "{http://www.w3.org/2005/Atom}title/{http://www.w3.org/2005/Atom}b")?.text).toBe("bold");
    expect(findtext(root, "missing")).toBeNull();
  });

  it("refuses what expat refuses, saying where", () => {
    expect(() => fromstring("<a>&nbsp;</a>")).toThrow("undefined entity: line 1, column 3");
    expect(() => fromstring("<a><b></a>")).toThrow("mismatched tag: line 1, column 8");
  });
});

describe("the launchd job", () => {
  const runner = { executable: "/Applications/Claude.app/Contents/MacOS/Claude", script: "/Users/ada/.dayonpaper/app/index.js" };

  it("runs the copied bundle with the Node that installed it, as plain Node under Electron", () => {
    const d = plistDict(6, 30, "/Users/ada/DayOnPaper/logs", { runner, which: () => null, env: { ANTHROPIC_API_KEY: "k" }, electron: true });
    expect(d.ProgramArguments).toEqual([runner.executable, runner.script, "run"]);
    expect(d.EnvironmentVariables).toEqual({
      PATH: "/Applications/Claude.app/Contents/MacOS:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
      ANTHROPIC_API_KEY: "k", ELECTRON_RUN_AS_NODE: "1",
    });
    expect(d.StartCalendarInterval).toEqual({ Hour: 6, Minute: 30 });
  });

  it("leaves ELECTRON_RUN_AS_NODE out for plain Node and writes plistlib's XML", () => {
    const xml = plistXml(plistDict(7, 0, "/logs", { runner, which: () => null, env: {}, electron: false }));
    expect(xml).not.toContain("ELECTRON_RUN_AS_NODE");
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<!DOCTYPE plist/);
    expect(xml).toContain("\t<key>RunAtLoad</key>\n\t<false/>\n");
  });
});

describe("HTTP", () => {
  it("writes float parameters as Python does", () => {
    expect(withParams("https://x/y", { latitude: 47, n: 1, on: true, s: "a b,c" }, ["latitude"])).toBe("https://x/y?latitude=47.0&n=1&on=true&s=a+b%2Cc");
  });

  it("raises httpx's errors by name", async () => {
    const saved = net.fetch;
    try {
      net.fetch = async () => new Response("", { status: 503 });
      await expect(get("https://x/feed", { timeout: 1 })).rejects.toMatchObject({ name: "HTTPStatusError", message: expect.stringMatching(/^Server error '503 Service Unavailable' for url 'https:\/\/x\/feed'/) });
      net.fetch = async () => { throw new DOMException("t", "TimeoutError"); };
      await expect(get("https://x/feed", { timeout: 1 })).rejects.toMatchObject({ name: "ReadTimeout" });
    } finally {
      net.fetch = saved;
    }
  });
});
