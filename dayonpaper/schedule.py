"""Daily schedule on macOS via launchd.

launchd (unlike cron) runs a missed calendar job when the Mac wakes, so a
paper scheduled for 6:00 still prints if the laptop was asleep at 6:00.
"""
from __future__ import annotations

import os
import plistlib
import shutil
import subprocess
import sys
from pathlib import Path

LABEL = "com.dayonpaper.daily"
PLIST = Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"


def plist_dict(hour: int, minute: int, log_dir: Path) -> dict:
    # launchd starts with a bare PATH; npx and node live in Homebrew paths.
    path = ":".join(dict.fromkeys([
        str(Path(sys.executable).parent), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin",
        *(os.path.dirname(p) for p in [shutil.which("npx"), shutil.which("node")] if p)]))
    return {
        "Label": LABEL,
        "ProgramArguments": [sys.executable, "-m", "dayonpaper.cli", "run"],
        "StartCalendarInterval": {"Hour": hour, "Minute": minute},
        "EnvironmentVariables": {"PATH": path},
        "StandardOutPath": str(log_dir / "daily.log"),
        "StandardErrorPath": str(log_dir / "daily.err.log"),
        "RunAtLoad": False,
    }


def install(at: str, log_dir: Path) -> list[str]:
    hour, minute = (int(x) for x in at.split(":"))
    log_dir.mkdir(parents=True, exist_ok=True)
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    uid = os.getuid()
    subprocess.run(["launchctl", "bootout", f"gui/{uid}", str(PLIST)], capture_output=True)
    PLIST.write_bytes(plistlib.dumps(plist_dict(hour, minute, log_dir)))
    p = subprocess.run(["launchctl", "bootstrap", f"gui/{uid}", str(PLIST)], capture_output=True, text=True)
    wake_h, wake_m = divmod(hour * 60 + minute - 5, 60)
    msgs = [f"Scheduled daily at {at} ({PLIST})."]
    if p.returncode != 0:
        msgs.append(f"launchctl said: {p.stderr.strip()}")
    msgs.append("To wake the Mac 5 minutes early (needs your password, run once):")
    msgs.append(f"  sudo pmset repeat wakeorpoweron MTWRFSU {wake_h % 24:02d}:{wake_m:02d}:00")
    msgs.append("Keep the MacBook plugged in; a closed lid on battery may not wake.")
    return msgs


def uninstall() -> str:
    subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}", str(PLIST)], capture_output=True)
    PLIST.unlink(missing_ok=True)
    return "Daily schedule removed. (Wake timer: `sudo pmset repeat cancel`.)"
