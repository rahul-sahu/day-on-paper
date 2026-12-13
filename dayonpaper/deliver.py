"""Getting the paper to the reader: printed, shown in the chat, or both.

delivery.method in config.toml:
  "both"  (default) print it, and also show it in the chat
  "chat"  show it in the chat only
  "print" print only; if printing fails, it is shown in the chat instead

The design leaves room for more methods later (for example "messages").
"""
from __future__ import annotations

import io
import os
import subprocess
import sys
from pathlib import Path

METHODS = ("both", "chat", "print")
DEFAULT_METHOD = "both"


def method(cfg) -> str:
    m = ((getattr(cfg, "delivery", None) or {}).get("method") or DEFAULT_METHOD).lower()
    return m if m in METHODS else DEFAULT_METHOD


def wants_print(m: str) -> bool:
    return m in ("both", "print")


def wants_chat(m: str) -> bool:
    return m in ("both", "chat")


def page_images(pdf_path: str | Path, width_px: int = 1100) -> list[bytes]:
    """Each page of the PDF as a PNG, sized to read comfortably in a chat window."""
    import pypdfium2 as pdfium
    pdf = pdfium.PdfDocument(str(pdf_path))
    out = []
    try:
        for i in range(len(pdf)):
            page = pdf[i]
            scale = width_px / page.get_width()
            img = page.render(scale=scale).to_pil()
            buf = io.BytesIO()
            img.convert("RGB").save(buf, format="PNG")
            out.append(buf.getvalue())
    finally:
        pdf.close()
    return out


def open_file(path: str | Path) -> bool:
    """Open the PDF in the computer's viewer (Preview on a Mac). Used by the command line."""
    try:
        if sys.platform == "darwin":
            subprocess.run(["open", str(path)], check=True, capture_output=True)
        elif os.name == "nt":
            os.startfile(str(path))  # type: ignore[attr-defined]
        else:
            subprocess.run(["xdg-open", str(path)], check=True, capture_output=True)
        return True
    except Exception:
        return False


HINTS = [  # (text in the lp error, plain-language hint)
    ("no default destination", "There's no default printer. Pick one in System Settings › Printers & Scanners, "
                               "or set [printer] name in ~/.dayonpaper/config.toml (see `dayonpaper printers`)."),
    ("does not exist", "That printer name isn't on this computer. Run `dayonpaper printers` to see the exact names."),
    ("not accepting", "The printer is paused or offline. Open System Settings › Printers & Scanners and resume it."),
    ("lp not found", "This computer has no print system (CUPS). Macs have it built in; on Linux install cups."),
    ("unable to connect", "The print service isn't running. On a Mac, restarting usually fixes it."),
    ("forbidden", "This app isn't allowed to print. Check your Mac's privacy settings for the app running Day on Paper."),
]


def explain_print_error(error: str) -> str:
    low = (error or "").lower()
    for needle, hint in HINTS:
        if needle in low:
            return hint
    return "The printer didn't accept the job. Check that it's on and connected, then try `dayonpaper printers`."
