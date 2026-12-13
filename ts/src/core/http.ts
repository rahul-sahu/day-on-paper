// GET with a timeout on Node's own fetch, standing in for httpx: errors take httpx's names
// (HTTPStatusError, ConnectError, ReadTimeout), so `errors` in get_headlines and get_quotes read
// as Python's do. `net.fetch` is swapped out by tests, so they never touch the network.
import { STATUS_CODES } from "node:http";
import { pyFloat } from "../render/py.js";

export const net = { fetch: (input: string, init: RequestInit): Promise<Response> => fetch(input, init) };

export class HttpError extends Error {
  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}

export interface Got { status: number; url: string; text: string }

export type Params = Record<string, string | number | boolean | null>;

/** httpx's way of writing a query value: floats as Python prints them, True as "true". */
function paramText(v: string | number | boolean | null, floats: boolean): string {
  if (v === null) return "";
  if (v === true) return "true";
  if (v === false) return "false";
  if (typeof v === "number") return floats && Number.isFinite(v) ? pyFloat(v) : String(v);
  return v;
}

/** Build url?query; `floats` lists the parameters that Python holds as floats (47.0, not 47). */
export function withParams(url: string, params: Params = {}, floats: readonly string[] = []): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) q.append(k, paramText(v, floats.includes(k)));
  const qs = q.toString();
  return qs ? `${url}${url.includes("?") ? "&" : "?"}${qs}` : url;
}

function charset(contentType: string | null): string {
  const m = /charset\s*=\s*"?([^";\s]+)/i.exec(contentType ?? "");
  return m ? m[1]! : "utf-8";
}

export interface GetOptions {
  headers?: Record<string, string>;
  /** seconds, like httpx's timeout */
  timeout: number;
  follow?: boolean;
}

/**
 * GET the URL and read the body as text (by the charset the server names, else UTF-8). Like
 * r.raise_for_status() after httpx's get: any status from 300 up (a redirect that isn't followed
 * included) throws HTTPStatusError with httpx's wording.
 */
export async function get(url: string, opts: GetOptions): Promise<Got> {
  return send(url, opts);
}

/**
 * POST a JSON body, as httpx.post(url, json=body) does, and read the answer as text. Unlike get,
 * the status is not checked here: the caller looks at it first (llm.py turns a 404 into its own
 * message) and then calls raiseForStatus, as Python calls r.raise_for_status().
 */
export async function postJson(url: string, body: unknown, opts: GetOptions): Promise<Got> {
  return send(url, opts, body, false);
}

/** GET without checking the status, as httpx.get(url).json() reads a 404's body too (doctor's Ollama check). */
export async function getUnchecked(url: string, opts: GetOptions): Promise<Got> {
  return send(url, opts, undefined, false);
}

/** r.raise_for_status(): httpx's error for any status from 300 up. */
export function raiseForStatus(r: Got, url: string): void {
  const status = r.status;
  if (status >= 300) {
    const reason = STATUS_CODES[status] ?? "";
    const kind = status < 400 ? "Redirect response" : status < 500 ? "Client error" : "Server error";
    throw new HttpError("HTTPStatusError",
      `${kind} '${status} ${reason}' for url '${url}'\nFor more information check: https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/${status}`);
  }
}

async function send(url: string, opts: GetOptions, body?: unknown, check = true): Promise<Got> {
  let res: Response;
  try {
    res = await net.fetch(url, {
      headers: body === undefined ? opts.headers : { ...opts.headers, "Content-Type": "application/json" },
      redirect: opts.follow ? "follow" : "manual",
      signal: AbortSignal.timeout(Math.round(opts.timeout * 1000)),
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    });
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    if (err.name === "TimeoutError" || err.name === "AbortError") throw new HttpError("ReadTimeout", "timed out");
    throw new HttpError("ConnectError", err.cause?.message ?? err.cause?.code ?? err.message);
  }
  let text: string;
  try {
    const bytes = new Uint8Array(await res.arrayBuffer());
    let decoder: TextDecoder;
    try { decoder = new TextDecoder(charset(res.headers.get("content-type"))); } catch { decoder = new TextDecoder("utf-8"); }
    text = decoder.decode(bytes);
  } catch (e) {
    const err = e as Error;
    if (err.name === "TimeoutError" || err.name === "AbortError") throw new HttpError("ReadTimeout", "timed out");
    throw new HttpError("ReadError", err.message);
  }
  const got = { status: res.status, url: res.url || url, text };
  if (check) raiseForStatus(got, url);
  return got;
}
