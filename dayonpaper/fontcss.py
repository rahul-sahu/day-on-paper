"""Bundled open-source fonts (SIL OFL 1.1), embedded in every edition so the paper
looks identical on any computer and with any PDF engine.

  Gelasio  -> metric-compatible with Georgia   (serif: body, headlines)
  Arimo    -> metric-compatible with Arial/Helvetica (sans: labels)
  Cousine  -> metric-compatible with Courier New (mono: word search)
"""
from __future__ import annotations

import base64
from functools import lru_cache
from pathlib import Path

DIR = Path(__file__).parent / "fonts"
RANGES = {'latin': 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD', 'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'}
FACES = [  # (css family, file stem, weight, style)
    ("DOP Serif", "gelasio", 400, "normal"), ("DOP Serif", "gelasio", 400, "italic"),
    ("DOP Serif", "gelasio", 700, "normal"), ("DOP Serif", "gelasio", 700, "italic"),
    ("DOP Sans", "arimo", 400, "normal"), ("DOP Sans", "arimo", 400, "italic"),
    ("DOP Sans", "arimo", 700, "normal"), ("DOP Sans", "arimo", 700, "italic"),
    ("DOP Mono", "cousine", 700, "normal"),
]


@lru_cache(maxsize=1)
def font_face_css() -> str:
    out = []
    for family, stem, weight, style in FACES:
        for subset, urange in RANGES.items():
            f = DIR / f"{stem}-{subset}-{weight}-{style}.woff2"
            if not f.exists():
                continue
            data = base64.b64encode(f.read_bytes()).decode()
            out.append(f"@font-face{{font-family:'{family}';font-style:{style};font-weight:{weight};"
                       f"src:url(data:font/woff2;base64,{data}) format('woff2');unicode-range:{urange};}}")
    return "\n".join(out)
