"""Keep every paper: a plain-folder archive on this computer.

    <output folder>/archive/            (~/DayOnPaper/archive by default)
      index.json                        every saved day, oldest first
      2026/
        2026-12-13/
          paper.pdf                     the paper as printed (paper.html if no PDF engine was found)
          edition.json                  everything on the paper, the day's puzzles, and each file's size and checksum

Plain files only: no database and no network. Re-making a day's paper replaces
that day's folder, so there is always one paper per day. The index is rebuilt
from the folders, so deleting or copying a day's folder by hand is safe.

Later, a cloud sync can upload any folder whose checksums it hasn't seen, and a
year-end book can read one year's folders in date order (see `days`).
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
from datetime import date, datetime, timezone
from pathlib import Path

from . import __version__

FORMAT = 2            # edition.json: 2 adds "puzzles" (1 had none; readers accept both)
INDEX_FORMAT = 1      # index.json is unchanged
INDEX = "index.json"
RECORD = "edition.json"
OFF = {"0", "off", "false", "no"}


def root(out_dir: str | Path) -> Path:
    """The archive folder inside an output folder."""
    return Path(out_dir).expanduser() / "archive"


def enabled(cfg=None) -> bool:
    """On unless [archive] enabled = false in config.toml, or DAYONPAPER_ARCHIVE=off."""
    if os.environ.get("DAYONPAPER_ARCHIVE", "").strip().lower() in OFF:
        return False
    return bool(((getattr(cfg, "archive", None) or {}) if cfg else {}).get("enabled", True))


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def _write_json(path: Path, data) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False, default=str), encoding="utf-8")
    os.replace(tmp, path)            # never leave a half-written file behind


def _copy(src: Path, dest: Path) -> None:
    tmp = dest.with_name(dest.name + ".tmp")
    shutil.copyfile(src, tmp)
    os.replace(tmp, dest)


def save(edition: dict, result: dict, model_label: str = "", out_dir: str | Path | None = None) -> dict:
    """Keep this paper in the archive and return where it went.

    `edition` is the edition as plain JSON (Edition.model_dump(mode="json", by_alias=True)).
    `result` is what render.build returned. The archive goes next to the paper
    unless `out_dir` says otherwise.
    """
    day = date.fromisoformat(str(edition["date"]))
    pdf, html = result.get("pdf_path"), result.get("html_path")
    keep = Path(pdf) if pdf and Path(pdf).exists() else Path(html) if html and Path(html).exists() else None
    if keep is None:
        raise FileNotFoundError("nothing was rendered, so there is no paper to keep")
    base = root(out_dir if out_dir else keep.parent)
    folder = base / f"{day.year:04d}" / day.isoformat()
    folder.mkdir(parents=True, exist_ok=True)

    dest = folder / f"paper{keep.suffix}"
    _copy(keep, dest)
    for old in folder.glob("paper.*"):      # a re-made paper replaces the earlier one, PDF or HTML
        if old != dest and not old.name.endswith(".tmp"):
            old.unlink()
    files = {dest.suffix.lstrip("."): {"name": dest.name, "bytes": dest.stat().st_size, "sha256": _sha256(dest)}}

    _write_json(folder / RECORD, {
        "format": FORMAT,
        "date": day.isoformat(),
        "saved_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "app_version": __version__,
        "model": model_label,
        "pages": result.get("pages"),
        "files": files,
        "edition": edition,
        "puzzles": result.get("puzzles") or [],
    })
    index = rebuild_index(base)
    return {"folder": str(folder), "file": str(dest), "papers_kept": len(index["days"])}


def _summary(rec: dict, folder: Path, base: Path) -> dict:
    e = rec.get("edition") or {}
    lead = next((n.get("headline") for n in (e.get("news_world") or []) + (e.get("news_local") or [])
                 if isinstance(n, dict) and n.get("headline")), "")
    files = rec.get("files") or {}
    return {"date": rec["date"], "folder": folder.relative_to(base).as_posix(),
            "file": next((f["name"] for f in files.values()), None), "pages": rec.get("pages"),
            "lead": lead, "saved_at": rec.get("saved_at")}


def rebuild_index(base: str | Path) -> dict:
    """Read every day's edition.json and write index.json. Folders that can't be read are listed under `skipped`."""
    base = Path(base)
    days, skipped = [], []
    for rec_path in sorted(base.glob(f"[0-9][0-9][0-9][0-9]/*/{RECORD}")):
        try:
            rec = json.loads(rec_path.read_text(encoding="utf-8"))
            date.fromisoformat(rec["date"])
            days.append(_summary(rec, rec_path.parent, base))
        except (OSError, ValueError, KeyError, TypeError):
            skipped.append(rec_path.parent.relative_to(base).as_posix())
    days.sort(key=lambda d: d["date"])
    index = {"format": INDEX_FORMAT, "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
             "days": days, "skipped": skipped}
    base.mkdir(parents=True, exist_ok=True)
    _write_json(base / INDEX, index)
    return index


def days(base: str | Path, year: int | None = None) -> list[dict]:
    """Saved days in date order, optionally for one year (what a year-end book would read)."""
    base = Path(base)
    if not (base / INDEX).exists():
        if not base.exists():
            return []
        rebuild_index(base)
    listed = json.loads((base / INDEX).read_text(encoding="utf-8"))["days"]
    return [d for d in listed if year is None or d["date"].startswith(f"{year:04d}-")]


def load(base: str | Path, day: date | str) -> dict:
    """One day's full record (edition.json), e.g. to lay it out again in a book.

    Format 1 records (saved before puzzles were kept) come back with "puzzles": [].
    """
    d = date.fromisoformat(str(day))
    rec = json.loads((Path(base) / f"{d.year:04d}" / d.isoformat() / RECORD).read_text(encoding="utf-8"))
    rec.setdefault("puzzles", [])
    return rec
