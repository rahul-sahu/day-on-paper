"""One function, many models. Swap providers in config; nothing else changes."""
from __future__ import annotations

import json
import os
import re

import httpx


class ModelError(RuntimeError):
    pass


def _extract_json(text: str):
    text = text.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", text, re.S)
        if not m:
            raise ModelError(f"model did not return JSON: {text[:200]!r}")
        return json.loads(m.group(0))


def complete_json(model_cfg: dict, system: str, user: str, schema: dict) -> dict:
    provider = model_cfg.get("provider", "ollama")
    if provider == "ollama":
        # Ollama's structured outputs constrain decoding to the schema: a big
        # reliability win for small models.
        url = model_cfg.get("ollama_url", "http://localhost:11434").rstrip("/") + "/api/chat"
        r = httpx.post(url, timeout=model_cfg.get("timeout", 600), json={
            "model": model_cfg.get("name", "gemma4:e4b"), "stream": False, "format": schema,
            "options": {"num_ctx": model_cfg.get("num_ctx", 16384), "temperature": 0.3},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]})
        if r.status_code == 404:
            raise ModelError(f"Model not found in Ollama. Run: ollama pull {model_cfg.get('name')}")
        r.raise_for_status()
        return _extract_json(r.json()["message"]["content"])

    if provider == "claude":
        try:
            import anthropic
        except ImportError as e:
            raise ModelError("pip install anthropic (and set ANTHROPIC_API_KEY) to use Claude") from e
        client = anthropic.Anthropic(api_key=os.environ.get("ANTHROPIC_API_KEY"))
        msg = client.messages.create(
            model=model_cfg.get("name", "claude-haiku-5-5"), max_tokens=4000,
            system=system + "\nRespond with only a JSON object matching this schema:\n" + json.dumps(schema),
            messages=[{"role": "user", "content": user}])
        return _extract_json("".join(b.text for b in msg.content if getattr(b, "type", "") == "text"))

    raise ModelError(f"unknown provider {provider!r}")


def label(model_cfg: dict) -> str:
    p = model_cfg.get("provider", "?")
    return "demo (no model)" if p == "demo" else f"{model_cfg.get('name', '')} via {p}"
