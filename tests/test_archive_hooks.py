"""Both ways of making a paper keep a copy in the archive."""
import json
from datetime import date
from pathlib import Path

from dayonpaper import archive, cli
from dayonpaper.config import Config
from dayonpaper.runner import run
from tests.fakes import HEADLINES

SAMPLE = json.loads((Path(__file__).parent.parent / "examples" / "sample_edition.json").read_text())


def _run(cfg, tmp_path, **kw):
    return run(cfg, day=date(2026, 12, 10), headlines=HEADLINES, market=[], events=[], birthday_events=[],
               yesterday_events=[], mood_log=tmp_path / "m.json", log=lambda *_: None, **kw)


def test_standalone_run_keeps_the_paper(tmp_path):
    r = _run(Config(output_dir=str(tmp_path), model={"provider": "demo"}), tmp_path)
    folder = tmp_path / "archive" / "2026" / "2026-12-10"
    assert r["archive"]["folder"] == str(folder)
    rec = archive.load(tmp_path / "archive", "2026-12-10")
    assert rec["pages"] == r["pages"] and rec["edition"]["date"] == "2026-12-10"
    kept = folder / rec["files"][next(iter(rec["files"]))]["name"]
    assert kept.read_bytes() == Path(r["pdf_path"] or r["html_path"]).read_bytes()


def test_run_can_skip_the_archive(tmp_path):
    _run(Config(output_dir=str(tmp_path), model={"provider": "demo"}), tmp_path, keep=False)
    _run(Config(output_dir=str(tmp_path / "off"), model={"provider": "demo"}, archive={"enabled": False}), tmp_path)
    assert not (tmp_path / "archive").exists() and not (tmp_path / "off" / "archive").exists()


def test_archive_trouble_never_stops_the_paper(tmp_path, monkeypatch):
    def boom(*a, **k):
        raise PermissionError("read-only disk")
    monkeypatch.setattr(archive, "save", boom)
    r = _run(Config(output_dir=str(tmp_path), model={"provider": "demo"}), tmp_path)
    assert r["html_path"] and "archive" not in r


def test_assistant_render_keeps_the_paper(tmp_path, monkeypatch):
    monkeypatch.setenv("DAYONPAPER_OUT", str(tmp_path))
    monkeypatch.setenv("HOME", str(tmp_path))  # no user config
    from dayonpaper.server import PRIVACY, render_newspaper
    r = render_newspaper(SAMPLE, "test")
    assert r["ok"] and r["archive"]["papers_kept"] == 1
    rec = archive.load(tmp_path / "archive", SAMPLE["date"])
    assert rec["model"] == "test" and rec["edition"]["news_world"][0]["headline"] == SAMPLE["news_world"][0]["headline"]
    assert "archive" in PRIVACY


def test_cli_lists_the_archive(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(cli.config_mod, "CONFIG_PATH", tmp_path / "none.toml")   # no config: default folder
    monkeypatch.setenv("HOME", str(tmp_path))
    out = tmp_path / "DayOnPaper"
    out.mkdir()
    for d in ("2026-12-10", "2026-12-11"):
        (out / f"p{d}.pdf").write_text("%PDF")
        archive.save({"date": d, "news_world": [{"headline": f"News {d}"}]},
                     {"pdf_path": str(out / f"p{d}.pdf"), "pages": 2})
    assert cli.main(["archive"]) == 0
    out = capsys.readouterr().out
    assert "2 papers kept in" in out and "2026-12-10  2026/2026-12-10/paper.pdf  · News 2026-12-10" in out
    assert cli.main(["archive", "--year", "2027"]) == 0
    assert "0 papers kept" in capsys.readouterr().out
