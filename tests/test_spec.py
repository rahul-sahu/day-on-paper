import json

from dayonpaper.schema import Edition
from dayonpaper.server import get_newspaper_spec


def test_spec_ends_with_real_json_schema():
    # The schema after the marker must parse as JSON, so any client (Python or TypeScript) can read it.
    text = get_newspaper_spec()
    marker = "\n\nJSON schema:\n"
    assert marker in text
    schema = json.loads(text.split(marker, 1)[1])
    assert schema == Edition.model_json_schema()
