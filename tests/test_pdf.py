import json
import os
from pathlib import Path

import pytest

from dayonpaper import pdf
from dayonpaper.server import render_newspaper

SAMPLE = json.loads((Path(__file__).parent.parent / "examples" / "sample_edition.json").read_text())
CHROME = os.environ.get("DAYONPAPER_CHROME") or pdf.find_chrome()


def _render(tmp_path, monkeypatch, engine):
    monkeypatch.setenv("DAYONPAPER_OUT", str(tmp_path))
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("DAYONPAPER_PDF_ENGINE", engine)
    return render_newspaper(SAMPLE, "test")


@pytest.mark.skipif(not CHROME, reason="no Chrome/Chromium on this machine")
def test_chrome_renders_two_pages_with_bundled_fonts(tmp_path, monkeypatch):
    r = _render(tmp_path, monkeypatch, "chrome")
    assert r["ok"] and r["engine"] == "chrome" and r["pages"] == 2
    raw = Path(r["pdf_path"]).read_bytes()          # embedded font names appear as /BaseFont /XXXXXX+Name
    assert b"Gelasio" in raw and b"Arimo" in raw


def test_no_engine_still_writes_html(tmp_path, monkeypatch):
    monkeypatch.setattr(pdf, "ENGINES", {"none": lambda *_: (_ for _ in ()).throw(pdf.PdfError("nothing here"))})
    monkeypatch.setenv("DAYONPAPER_OUT", str(tmp_path))
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.delenv("DAYONPAPER_PDF_ENGINE", raising=False)
    r = render_newspaper(SAMPLE, "test")
    assert r["ok"] and r["pdf_path"] is None and Path(r["html_path"]).exists()
    assert "Install Google Chrome" in r["note"]


def test_engine_order_falls_back(tmp_path, monkeypatch):
    calls = []

    def broken(h, p):
        calls.append("chrome")
        raise pdf.PdfError("no chrome")

    def works(h, p):
        calls.append("next")
        Path(p).write_bytes(Path(__file__).parent.parent.joinpath("examples/sample.pdf").read_bytes())

    monkeypatch.setattr(pdf, "ENGINES", {"chrome": broken, "playwright": works})
    monkeypatch.delenv("DAYONPAPER_PDF_ENGINE", raising=False)
    html = tmp_path / "x.html"
    html.write_text("<html></html>")
    r = pdf.html_to_pdf(html, tmp_path / "x.pdf")
    assert calls == ["chrome", "next"] and r == {"engine": "playwright", "pages": 2}


def test_fonts_are_embedded_in_the_html(tmp_path, monkeypatch):
    monkeypatch.setenv("DAYONPAPER_OUT", str(tmp_path))
    monkeypatch.setenv("HOME", str(tmp_path))
    html = Path(render_newspaper(SAMPLE, "test")["html_path"]).read_text()
    assert html.count("@font-face") >= 9 and "font/woff2;base64" in html and "'DOP Serif'" in html
