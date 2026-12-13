"""The local archive: one folder per day, an index, nothing but plain files."""
import json
from pathlib import Path

from dayonpaper import archive


def _paper(out: Path, day: str, text: str = "%PDF-1.7 fake", pdf: bool = True) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    html = out / f"dayonpaper-{day}.html"
    html.write_text(f"<html>{text}</html>")
    result = {"html_path": str(html), "pdf_path": None, "pages": None}
    if pdf:
        p = out / f"dayonpaper-{day}.pdf"
        p.write_text(text)
        result.update(pdf_path=str(p), pages=2)
    return result


def _edition(day: str, headline: str = "Otters learn to juggle") -> dict:
    return {"date": day, "reader": "Alex", "news_world": [{"headline": headline, "summary": "s", "source": "AP"}],
            "schedule": [{"start": "09:00", "end": "09:30", "title": "Standup", "with": ["Sam"]}]}


def test_save_keeps_pdf_record_and_index(tmp_path):
    r = archive.save(_edition("2026-12-13"), _paper(tmp_path, "2026-12-13"), "test-model")
    folder = tmp_path / "archive" / "2026" / "2026-12-13"
    assert r["folder"] == str(folder) and r["papers_kept"] == 1
    assert (folder / "paper.pdf").read_text() == "%PDF-1.7 fake"
    assert not (folder / "paper.html").exists()                    # the PDF is the paper; no duplicate
    rec = json.loads((folder / "edition.json").read_text())
    assert rec["format"] == 2 and rec["date"] == "2026-12-13" and rec["model"] == "test-model" and rec["pages"] == 2
    assert rec["edition"]["schedule"][0]["with"] == ["Sam"]          # the day's content, as it was rendered
    f = rec["files"]["pdf"]
    assert f["name"] == "paper.pdf" and f["bytes"] == len("%PDF-1.7 fake") and len(f["sha256"]) == 64
    idx = json.loads((tmp_path / "archive" / "index.json").read_text())
    assert idx["format"] == 1 and rec["puzzles"] == []                # no puzzles in this fake result
    assert idx["days"] == [{"date": "2026-12-13", "folder": "2026/2026-12-13", "file": "paper.pdf", "pages": 2,
                            "lead": "Otters learn to juggle", "saved_at": rec["saved_at"]}]
    assert not list((tmp_path / "archive").rglob("*.tmp"))          # nothing half-written left behind


def test_remaking_a_day_replaces_it(tmp_path):
    archive.save(_edition("2026-12-13", "First try"), _paper(tmp_path, "2026-12-13", "one"))
    r = archive.save(_edition("2026-12-13", "Second try"), _paper(tmp_path, "2026-12-13", "two"))
    folder = Path(r["folder"])
    assert r["papers_kept"] == 1
    assert (folder / "paper.pdf").read_text() == "two"
    assert archive.days(tmp_path / "archive")[0]["lead"] == "Second try"


def test_html_kept_when_no_pdf_engine_and_stale_pdf_removed(tmp_path):
    archive.save(_edition("2026-12-13"), _paper(tmp_path, "2026-12-13"))
    r = archive.save(_edition("2026-12-13"), _paper(tmp_path / "html-only", "2026-12-13", pdf=False),
                     out_dir=tmp_path)
    folder = Path(r["folder"])
    assert sorted(p.name for p in folder.iterdir()) == ["edition.json", "paper.html"]
    assert archive.load(tmp_path / "archive", "2026-12-13")["files"]["html"]["name"] == "paper.html"


def test_days_in_order_by_year_and_bad_folders_skipped(tmp_path):
    for d in ("2027-01-02", "2026-12-31", "2026-06-01"):
        archive.save(_edition(d), _paper(tmp_path, d))
    base = tmp_path / "archive"
    bad = base / "2026" / "2026-07-04"
    bad.mkdir()
    (bad / "edition.json").write_text("{not json")
    idx = archive.rebuild_index(base)
    assert [d["date"] for d in idx["days"]] == ["2026-06-01", "2026-12-31", "2027-01-02"]
    assert idx["skipped"] == ["2026/2026-07-04"]
    assert [d["date"] for d in archive.days(base, 2026)] == ["2026-06-01", "2026-12-31"]
    (base / "index.json").unlink()                                   # the index is rebuilt from the folders
    assert len(archive.days(base)) == 3
    assert archive.days(tmp_path / "nothing-here") == []


def test_nothing_rendered_is_an_error(tmp_path):
    import pytest
    with pytest.raises(FileNotFoundError):
        archive.save(_edition("2026-12-13"), {"html_path": None, "pdf_path": None})


def test_on_by_default_and_can_be_turned_off(monkeypatch):
    class Cfg:
        archive = {"enabled": False}
    monkeypatch.delenv("DAYONPAPER_ARCHIVE", raising=False)
    assert archive.enabled(None) and archive.enabled(object())
    assert not archive.enabled(Cfg())
    monkeypatch.setenv("DAYONPAPER_ARCHIVE", "off")
    assert not archive.enabled(None)


def test_puzzles_are_kept_with_the_day(tmp_path):
    kept = [{"kind": "riddle", "title": "Riddle", "prompt": "What has keys but no locks?", "answer": "A piano"}]
    paper = {**_paper(tmp_path, "2026-12-14"), "puzzles": kept}
    archive.save(_edition("2026-12-14"), paper)
    assert archive.load(tmp_path / "archive", "2026-12-14")["puzzles"] == kept


def test_format_1_records_still_load(tmp_path):
    folder = tmp_path / "archive" / "2026" / "2026-12-12"
    folder.mkdir(parents=True)
    (folder / "edition.json").write_text(json.dumps({"format": 1, "date": "2026-12-12", "files": {},
                                                     "edition": _edition("2026-12-12")}))
    rec = archive.load(tmp_path / "archive", "2026-12-12")
    assert rec["format"] == 1 and rec["puzzles"] == []
    assert [d["date"] for d in archive.days(tmp_path / "archive")] == ["2026-12-12"]
