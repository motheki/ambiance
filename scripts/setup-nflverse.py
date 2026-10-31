#!/usr/bin/env python3
"""Prepare the pinned nflreadpy source clone (does not install packages)."""
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
REVISION = "e7e87b2ef626b8672279db25432b1554ee13348a"
CLONE = ROOT / ".tooling-verification/nflreadpy"


def main():
    if not CLONE.exists():
        CLONE.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "clone", "https://github.com/nflverse/nflreadpy.git", str(CLONE)], check=True)
    origin = subprocess.check_output(["git", "-C", str(CLONE), "remote", "get-url", "origin"], text=True).strip()
    if origin not in {"https://github.com/nflverse/nflreadpy.git", "https://github.com/nflverse/nflreadpy", "git@github.com:nflverse/nflreadpy.git"}:
        raise SystemExit("Existing loader clone has an unexpected origin")
    if subprocess.check_output(["git", "-C", str(CLONE), "status", "--porcelain"], text=True).strip():
        raise SystemExit("Existing loader clone has local changes; preserve and inspect them first")
    subprocess.run(["git", "-C", str(CLONE), "checkout", "--detach", REVISION], check=True)
    print(f"Pinned nflreadpy clone ready at {CLONE}")


if __name__ == "__main__":
    main()
