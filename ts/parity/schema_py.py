"""Python side of the schema comparison: reads a JSON list of inputs on stdin and prints, for
each, either the normalized edition or its errors as {field, problem, custom}.

Run from the repo root so `dayonpaper` imports. Only pydantic is needed.
"""
import json
import math
import sys

from pydantic import ValidationError

from dayonpaper.schema import Edition


def plain(v):
    """JSON has no inf or nan; spell them out so both sides compare them."""
    if isinstance(v, float) and not math.isfinite(v):
        return {"nonfinite": repr(v)}
    if isinstance(v, dict):
        return {k: plain(x) for k, x in v.items()}
    if isinstance(v, list):
        return [plain(x) for x in v]
    return v


def check(raw):
    try:
        e = Edition.model_validate(raw)
    except ValidationError as err:
        out = []
        for x in err.errors():
            msg = x["msg"]
            custom = x["type"] == "value_error"
            if custom and msg.startswith("Value error, "):
                msg = msg[len("Value error, "):]
            out.append({"field": ".".join(str(p) for p in x["loc"]), "problem": msg, "custom": custom})
        return {"ok": False, "errors": out}
    return {"ok": True, "edition": plain(e.model_dump(mode="json", by_alias=True))}


print(json.dumps([check(c) for c in json.load(sys.stdin)], ensure_ascii=False, allow_nan=False))
