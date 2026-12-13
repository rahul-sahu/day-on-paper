import json
import tomllib
from datetime import date
from pathlib import Path

from dayonpaper import deliver, printing
from dayonpaper.config import Config
from dayonpaper.runner import run
from tests.fakes import HEADLINES

SAMPLE = json.loads((Path(__file__).parent.parent / "examples" / "sample_edition.json").read_text())
SAMPLE_PDF = Path(__file__).parent.parent / "examples" / "sample.pdf"


def test_delivery_method_defaults_and_validation():
    assert deliver.method(Config()) == "both"
    assert deliver.method(Config(delivery={"method": "CHAT"})) == "chat"
    assert deliver.method(Config(delivery={"method": "fax"})) == "both"
    assert deliver.wants_print("both") and deliver.wants_chat("both")
    assert deliver.wants_chat("chat") and not deliver.wants_print("chat")


def test_print_errors_become_plain_hints():
    assert "default printer" in deliver.explain_print_error("lp: Error - no default destination available.")
    assert "dayonpaper printers" in deliver.explain_print_error("lp: The printer or class does not exist.")
    assert deliver.explain_print_error("something odd")  # always says something useful


def test_pdf_pages_become_png_images():
    pages = deliver.page_images(SAMPLE_PDF)
    assert len(pages) == 2 and all(p[:8] == b"\x89PNG\r\n\x1a\n" for p in pages)


def _server(tmp_path, monkeypatch):
    monkeypatch.setenv("DAYONPAPER_OUT", str(tmp_path / "out"))
    monkeypatch.setenv("HOME", str(tmp_path))
    from dayonpaper import server
    return server


def test_show_newspaper_returns_both_pages_as_images(tmp_path, monkeypatch):
    server = _server(tmp_path, monkeypatch)
    r = server.render_newspaper(SAMPLE, "test")
    out = server.show_newspaper(r["pdf_path"])
    assert isinstance(out[0], str) and r["pdf_path"] in out[0]
    assert len(out) == 3 and all(type(x).__name__ == "Image" for x in out[1:])


def test_show_newspaper_refuses_files_outside_the_folder(tmp_path, monkeypatch):
    server = _server(tmp_path, monkeypatch)
    assert "isn't an edition" in server.show_newspaper("/etc/passwd")


def test_failed_print_points_to_chat(tmp_path, monkeypatch):
    server = _server(tmp_path, monkeypatch)
    r = server.render_newspaper(SAMPLE, "test")
    monkeypatch.setattr(printing, "print_pdf", lambda *a, **k: {"ok": False, "error": "lp: Error - no default destination available."})
    p = server.print_newspaper(r["pdf_path"])
    assert not p["ok"] and "default printer" in p["hint"] and "show_newspaper" in p["next"]


def test_save_delivery_preference_keeps_other_settings(tmp_path, monkeypatch):
    server = _server(tmp_path, monkeypatch)
    from dayonpaper import config
    monkeypatch.setattr(config, "CONFIG_PATH", tmp_path / ".dayonpaper" / "config.toml")
    config.CONFIG_PATH.parent.mkdir(parents=True)
    config.CONFIG_PATH.write_text('reader = "Alex"\n\n[printer]\nduplex = true\n')
    r = server.save_delivery_preference("chat", printer="Office_HP")
    data = tomllib.loads(config.CONFIG_PATH.read_text())
    assert r["ok"] and data["delivery"]["method"] == "chat" and data["printer"]["name"] == "Office_HP"
    assert data["reader"] == "Alex" and data["printer"]["duplex"] is True
    assert not server.save_delivery_preference("fax")["ok"]


def _cfg(tmp_path, how):
    return Config(output_dir=str(tmp_path), model={"provider": "demo"}, printer={"enabled": True},
                  delivery={"method": how})


def _run(cfg, tmp_path, logs):
    return run(cfg, day=date(2026, 12, 10), headlines=HEADLINES, market=[], events=[], birthday_events=[],
               yesterday_events=[], mood_log=tmp_path / "m.json", log=logs.append)


def test_cli_falls_back_to_opening_the_pdf_when_printing_fails(tmp_path, monkeypatch):
    opened, logs = [], []
    monkeypatch.setattr(printing, "print_pdf", lambda *a, **k: {"ok": False, "error": "lp: Error - no default destination available."})
    monkeypatch.setattr(deliver, "open_file", lambda p: opened.append(p) or True)
    r = _run(_cfg(tmp_path, "print"), tmp_path, logs)
    assert opened == [r["pdf_path"]] and r["print"]["hint"]
    assert any("printing failed" in l for l in logs)


def test_cli_chat_delivery_skips_the_printer(tmp_path, monkeypatch):
    printed, opened = [], []
    monkeypatch.setattr(printing, "print_pdf", lambda *a, **k: printed.append(a) or {"ok": True, "job": "x"})
    monkeypatch.setattr(deliver, "open_file", lambda p: opened.append(p) or True)
    _run(_cfg(tmp_path, "chat"), tmp_path, [])
    assert printed == [] and len(opened) == 1
