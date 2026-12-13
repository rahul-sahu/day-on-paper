"""HTML -> PDF, using a browser most people already have.

Order (override with DAYONPAPER_PDF_ENGINE=chrome|playwright|weasyprint):
  1. chrome      Google Chrome, Microsoft Edge, Brave or Chromium, run headless. Nothing to install.
  2. playwright  `pip install playwright && playwright install chromium` (downloads a browser once).
  3. weasyprint  `pip install weasyprint` plus the pango system library (the old default).
"""
from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
from pathlib import Path

MAC_APPS = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
]
WIN_APPS = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]
PATH_NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser", "chrome"]


class PdfError(RuntimeError):
    pass


def find_chrome() -> str | None:
    if os.environ.get("DAYONPAPER_CHROME"):
        return os.environ["DAYONPAPER_CHROME"]
    for p in MAC_APPS + WIN_APPS:
        if Path(p).exists():
            return p
    for n in PATH_NAMES:
        if shutil.which(n):
            return shutil.which(n)
    return None


def _chrome(html_path: Path, pdf_path: Path) -> None:
    exe = find_chrome()
    if not exe:
        raise PdfError("no Chrome, Edge, Brave or Chromium found")
    with tempfile.TemporaryDirectory() as profile:  # never touch the user's real browser profile
        cmd = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
               "--disable-background-networking", "--disable-component-update", "--disable-sync",
               "--disable-extensions", "--metrics-recording-only", "--no-service-autorun",
               # Google Chrome on macOS clones its own app into a temp folder at every start, and
               # macOS then asks the reader to give App Management to whatever started Chrome
               # (Claude, a terminal). This switch turns the clone off. Chrome reads only one
               # --disable-features, so add to this one.
               "--disable-features=MacAppCodeSignClone",
               f"--user-data-dir={profile}", "--no-pdf-header-footer", "--print-to-pdf-no-header",
               "--run-all-compositor-stages-before-draw", "--virtual-time-budget=5000",
               f"--print-to-pdf={pdf_path}", html_path.resolve().as_uri()]
        if os.environ.get("DAYONPAPER_CHROME_NO_SANDBOX"):  # containers/CI only
            cmd.insert(1, "--no-sandbox")
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    if not pdf_path.exists() or pdf_path.stat().st_size == 0:
        raise PdfError(f"Chrome did not write a PDF ({(p.stderr or p.stdout).strip()[-300:]})")


def _playwright(html_path: Path, pdf_path: Path) -> None:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as e:
        raise PdfError("playwright not installed") from e
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        page = b.new_page()
        page.goto(html_path.resolve().as_uri(), wait_until="load")
        page.pdf(path=str(pdf_path), prefer_css_page_size=True, print_background=True)
        b.close()


def _weasyprint(html_path: Path, pdf_path: Path) -> None:
    try:
        from weasyprint import HTML
    except Exception as e:  # ImportError, or OSError when pango is missing
        raise PdfError("weasyprint not available") from e
    HTML(filename=str(html_path)).write_pdf(pdf_path)


ENGINES = {"chrome": _chrome, "playwright": _playwright, "weasyprint": _weasyprint}


def page_count(pdf_path: Path) -> int:
    from pypdf import PdfReader
    return len(PdfReader(str(pdf_path)).pages)


def html_to_pdf(html_path: Path, pdf_path: Path) -> dict:
    """Try engines in order; return {'engine', 'pages'}. Raises PdfError if none works."""
    want = os.environ.get("DAYONPAPER_PDF_ENGINE", "").lower()
    order = [want] if want in ENGINES else list(ENGINES)
    errors = []
    for name in order:
        pdf_path.unlink(missing_ok=True)
        try:
            ENGINES[name](html_path, pdf_path)
            return {"engine": name, "pages": page_count(pdf_path)}
        except Exception as e:
            errors.append(f"{name}: {e}")
    raise PdfError("; ".join(errors))


def available() -> list[str]:
    """Engines that look usable on this machine (for `dayonpaper doctor`)."""
    out = []
    if find_chrome():
        out.append("chrome")
    try:
        import playwright  # noqa: F401
        out.append("playwright")
    except ImportError:
        pass
    try:
        import weasyprint  # noqa: F401
        out.append("weasyprint")
    except Exception:
        pass
    return out
