#!/usr/bin/env python3
"""Refresh all published assets, build a validated snapshot, optionally publish.

Setup: python scripts/setup-nflverse.py
       pip install -r scripts/requirements-nflverse.txt -e .tooling-verification/nflreadpy
Run:   python scripts/sync-nflverse.py [--publish --confirm-database my_db]
Requires gh authentication for release metadata (GH_TOKEN in CI), and a native
MotherDuck token only when publishing. No source credentials are sent to downloads.
"""
import argparse
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--publish", action="store_true")
    parser.add_argument("--confirm-database")
    parser.add_argument("--max-assets", type=int, default=5000)
    args = parser.parse_args()
    if args.publish and args.confirm_database != "my_db":
        parser.error("Publishing requires --confirm-database my_db")
    def run(script, *arguments):
        subprocess.run([sys.executable, "-B", str(ROOT / "scripts" / script), *arguments], check=True, cwd=ROOT)
    run("backfill-nflverse.py", "--discover", "--retry-failed", "--max-assets", str(args.max_assets))
    manifest = json.loads((ROOT / "data/nflverse-backfill/manifest.json").read_text())
    if manifest["counts"] != {"complete": manifest["planned_assets"]}:
        raise SystemExit("Backfill remains incomplete; keeping the previous published snapshot")
    run("model-nflverse.py")
    if args.publish:
        run("publish-nflverse.py", "--apply", "--confirm-database", args.confirm_database)


if __name__ == "__main__":
    main()
