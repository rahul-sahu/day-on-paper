"""Print through CUPS, which macOS and Linux both use (`lp` / `lpstat`)."""
from __future__ import annotations

import shutil
import subprocess


def list_printers() -> dict:
    if not shutil.which("lpstat"):
        return {"printers": [], "default": None, "error": "lpstat not found (CUPS not installed?)"}
    out = subprocess.run(["lpstat", "-p", "-d"], capture_output=True, text=True).stdout
    printers = [l.split()[1] for l in out.splitlines() if l.startswith("printer ")]
    default = next((l.split(":", 1)[1].strip() for l in out.splitlines() if "default destination" in l), None)
    return {"printers": printers, "default": default}


def build_command(pdf_path: str, printer: str | None = None, duplex: bool = True, copies: int = 1) -> list[str]:
    cmd = ["lp", "-n", str(copies), "-o", "media=Letter", "-o", "fit-to-page"]
    cmd += ["-o", "sides=two-sided-long-edge" if duplex else "sides=one-sided"]
    if printer:
        cmd += ["-d", printer]
    cmd += ["-t", "Day on Paper", pdf_path]
    return cmd


def print_pdf(pdf_path: str, printer: str | None = None, duplex: bool = True, copies: int = 1) -> dict:
    """Send a PDF to the printer. Returns {'ok', 'job' | 'error'}."""
    if not shutil.which("lp"):
        return {"ok": False, "error": "lp not found. Printing needs CUPS (built into macOS)."}
    p = subprocess.run(build_command(pdf_path, printer, duplex, copies), capture_output=True, text=True)
    if p.returncode != 0:
        return {"ok": False, "error": (p.stderr or p.stdout).strip()[:300]}
    return {"ok": True, "job": p.stdout.strip()}
