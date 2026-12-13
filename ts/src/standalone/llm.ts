// One function, many models: ported from dayonpaper/llm.py. Swap providers in config.toml's [model]
// section; nothing else changes. Both providers are plain HTTP over fetch:
//   ollama  a local model through Ollama's /api/chat, with structured outputs (the reply is held to
//           the JSON schema while it is written, a big help for small models)
//   claude  the Claude API's /v1/messages, with the schema in the system prompt (needs
//           ANTHROPIC_API_KEY). Python uses the anthropic package; this sends the same request.
import { pyGet, pyRstripChars, pyStrip, pyTypeName } from "../logic/py.js";
import { pyStr } from "../render/py.js";
import { net, postJson, raiseForStatus } from "../core/http.js";
import { jsonLoads, pyDumps } from "../core/py.js";
import { repr } from "./repr.js";

export type ModelConfig = Record<string, unknown>;

export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelError";
  }
}

/** An error named as the Python one it stands for (KeyError, AnthropicError, NotFoundError, ...). */
export class NamedError extends Error {
  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}

/** _extract_json: the reply as JSON, or the outermost {...} in it when there is text around it. */
export function extractJson(text: string): unknown {
  const t = pyStrip(text);
  try {
    return jsonLoads(t);
  } catch {
    const m = /\{[\s\S]*\}/.exec(t);
    if (!m) throw new ModelError(`model did not return JSON: ${repr(Array.from(t).slice(0, 200).join(""))}`);
    return jsonLoads(m[0]);
  }
}

/** r.json()["message"]["content"], failing as Python does. */
function item(obj: unknown, key: string): unknown {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    const kind = obj === null ? "NoneType" : Array.isArray(obj) ? "list" : typeof obj === "string" ? "str" : typeof obj === "number" ? (Number.isInteger(obj) ? "int" : "float") : "bool";
    if (Array.isArray(obj)) throw new NamedError("TypeError", "list indices must be integers or slices, not str");
    if (typeof obj === "string") throw new NamedError("TypeError", "string indices must be integers, not 'str'");
    throw new NamedError("TypeError", `'${kind}' object is not subscriptable`);
  }
  if (!Object.prototype.hasOwnProperty.call(obj, key)) throw new NamedError("KeyError", `'${key}'`);
  return (obj as Record<string, unknown>)[key];
}

/** How long the Claude API client waits before trying again (seconds), as the anthropic package. */
export const timing = { retryDelay: (n: number) => Math.min(0.5 * 2 ** n, 8) * (1 - 0.25 * Math.random()) };

const API_ERRORS: Record<number, string> = { 400: "BadRequestError", 401: "AuthenticationError", 403: "PermissionDeniedError",
  404: "NotFoundError", 409: "ConflictError", 413: "RequestTooLargeError", 422: "UnprocessableEntityError",
  429: "RateLimitError", 529: "OverloadedError" };

/** The anthropic package's error for a status: "Error code: 401 - {...}" with the body as Python prints it. */
function apiError(status: number, text: string): NamedError {
  const name = API_ERRORS[status] ?? (status >= 500 ? "InternalServerError" : "APIStatusError");
  const body = pyStrip(text);
  let msg: string;
  try {
    msg = `Error code: ${status} - ${repr(jsonLoads(body))}`;
  } catch {
    msg = body || `Error code: ${status}`;
  }
  return new NamedError(name, msg);
}

async function claude(cfg: ModelConfig, system: string, user: string, schema: unknown): Promise<unknown> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (key === undefined) {
    throw new NamedError("AnthropicError", "The api_key client option must be set either by passing api_key to the client or by setting the ANTHROPIC_API_KEY environment variable");
  }
  const body = {
    model: pyGet(cfg, "name", "claude-haiku-5-5"), max_tokens: 4000,
    system: system + "\nRespond with only a JSON object matching this schema:\n" + pyDumps(schema),
    messages: [{ role: "user", content: user }],
  };
  const url = "https://api.anthropic.com/v1/messages";
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await net.fetch(url, {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(600_000),
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (e) {
      const timedOut = (e as Error).name === "TimeoutError" || (e as Error).name === "AbortError";
      if (attempt < 2) { await sleep(timing.retryDelay(attempt)); continue; }
      throw timedOut ? new NamedError("APITimeoutError", "Request timed out.") : new NamedError("APIConnectionError", "Connection error.");
    }
    const text = await res.text();
    if (res.status >= 200 && res.status < 300) {
      const msg = jsonLoads(text) as { content?: { type?: string; text?: string }[] };
      return extractJson((msg.content ?? []).filter((b) => b && b.type === "text").map((b) => b.text ?? "").join(""));
    }
    const retry = res.headers.get("x-should-retry");
    const again = retry === "true" || (retry !== "false" && (res.status === 408 || res.status === 409 || res.status === 429 || res.status >= 500));
    if (again && attempt < 2) { await sleep(timing.retryDelay(attempt)); continue; }
    throw apiError(res.status, text);
  }
}

const sleep = (s: number) => new Promise((done) => setTimeout(done, s * 1000));

/** complete_json: ask the model for a JSON object that matches `schema`. */
export async function completeJson(cfg: ModelConfig, system: string, user: string, schema: unknown): Promise<unknown> {
  const provider = pyGet(cfg, "provider", "ollama");
  if (provider === "ollama") {
    const url = pyRstripChars(pyStr(pyGet(cfg, "ollama_url", "http://localhost:11434")), "/") + "/api/chat";
    const timeout = pyGet(cfg, "timeout", 600) as number;
    const r = await postJson(url, {
      model: pyGet(cfg, "name", "gemma4:e4b"), stream: false, format: schema,
      options: { num_ctx: pyGet(cfg, "num_ctx", 16384), temperature: 0.3 },
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }, { timeout });
    if (r.status === 404) throw new ModelError(`Model not found in Ollama. Run: ollama pull ${pyStr(pyGet(cfg, "name"))}`);
    raiseForStatus(r, url);
    const content = item(item(jsonLoads(r.text), "message"), "content");
    if (typeof content !== "string") throw new NamedError("AttributeError", `'${pyTypeName(content)}' object has no attribute 'strip'`);
    return extractJson(content);
  }
  if (provider === "claude") return claude(cfg, system, user, schema);
  throw new ModelError(`unknown provider ${repr(provider)}`);
}

/** label: "gemma4:e4b via ollama", or "demo (no model)"; printed in the paper's footer. */
export function label(cfg: ModelConfig): string {
  const p = pyGet(cfg, "provider", "?");
  return p === "demo" ? "demo (no model)" : `${pyStr(pyGet(cfg, "name", ""))} via ${pyStr(p)}`;
}

