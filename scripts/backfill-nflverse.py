#!/usr/bin/env python3
"""Raw-only, metadata-driven nflreadpy backfill. No database or app dependencies.

Bootstrap (from repository root):
  gh repo clone nflverse/nflreadpy .tooling-verification/nflreadpy
  uv venv .tooling-verification/nflreadpy-venv
  uv pip install --python .tooling-verification/nflreadpy-venv/bin/python -e .tooling-verification/nflreadpy rdata pyarrow
  .tooling-verification/nflreadpy-venv/bin/python scripts/backfill-nflverse.py --discover
  .tooling-verification/nflreadpy-venv/bin/python scripts/backfill-nflverse.py --max-assets 100

Re-run bounded batches to resume. Completed files are checksum-verified before
skipping. Failures stay failures; --retry-failed retries non-authorization errors.
HTTP 401/403 are never retried or bypassed. No provider credentials are used.
The cloned package's public load functions run with a streaming-to-disk transport
adapter in place of its in-memory HTTP transport. Unsupported published assets
use its downloader directly and explicitly record that exception. RDS-only
assets use rdata.read_rds without executing R code, also recorded as exceptions.
Source bytes are retained separately from loader-returned, partitioned Parquet.
"""

import argparse
import base64
import collections
import datetime as dt
import fcntl
import gc
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import warnings
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/nflverse-backfill"
CLONE = ROOT / ".tooling-verification/nflreadpy"
CORE = ["schedules", "teams", "players", "rosters", "stats_player", "stats_team", "pbp"]
MAX_FILE = 256 * 1024 * 1024


def now():
    return dt.datetime.now(dt.UTC).isoformat()


def dump(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w") as f:
        json.dump(value, f, indent=2, default=str)
        f.write("\n")
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(path)


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def gh_json(endpoint):
    return json.loads(
        subprocess.check_output(["gh", "api", "--paginate", "--slurp", endpoint])
    )


def discover():
    meta = OUT / "metadata"
    for name, repo in [
        ("nflverse-data", "nflverse/nflverse-data"),
        ("ffopportunity", "ffverse/ffopportunity"),
    ]:
        dump(
            meta / f"{name}-releases.json",
            gh_json(f"repos/{repo}/releases?per_page=100"),
        )
    revision = gh_json("repos/dynastyprocess/data/commits/master")[0]["sha"]
    dump(
        meta / "dynastyprocess-revision.json",
        {"commit": revision, "retrieved_at": now()},
    )
    tree = gh_json(f"repos/dynastyprocess/data/git/trees/{revision}?recursive=1")[0]
    if tree.get("truncated"):
        raise RuntimeError(
            "DynastyProcess inventory truncated; do not claim complete coverage"
        )
    dump(meta / "dynastyprocess-tree.json", tree)
    for name, repo in [
        ("nflverse-data", "nflverse/nflverse-data"),
        ("ffopportunity", "ffverse/ffopportunity"),
        ("dynastyprocess", "dynastyprocess/data"),
    ]:
        license_doc = gh_json(f"repos/{repo}/license")[0]
        dump(meta / f"{name}-license.json", license_doc)
        (meta / f"{name}-license.txt").write_bytes(
            base64.b64decode(license_doc["content"])
        )
    for name in ("README.md", "LICENSE.md"):
        shutil.copyfile(CLONE / name, meta / f"nflreadpy-{name}")
    dump(
        meta / "discovery.json",
        {
            "retrieved_at": now(),
            "method": "gh api public repository metadata; data transport is anonymous",
            "nflreadpy_commit": subprocess.check_output(
                ["git", "-C", str(CLONE), "rev-parse", "HEAD"], text=True
            ).strip(),
        },
    )


def license_info(family, repo):
    if family in {"ftn_charting", "pbp_participation"}:
        return {
            "id": "CC-BY-SA-4.0",
            "source": "https://nflreadr.nflverse.com/reference/load_"
            + ("participation" if family == "pbp_participation" else "ftn_charting")
            + ".html",
            "attribution": "FTN Data via nflverse; participation <=2022: NFL NextGenStats via nflverse",
            "note": "Family-specific documentation overrides broad repository license",
        }
    if repo == "nflverse-data":
        return {
            "id": "CC-BY-4.0",
            "source": "https://github.com/nflverse/nflverse-data/blob/master/LICENSE",
            "attribution": "nflverse and original source named in the retained release description",
            "note": "Broad repository data license; no grant to access restricted upstream APIs",
        }
    return {
        "id": "data-license-unverified",
        "repository_license": "GPL-3.0",
        "source": f"metadata/{repo}-license.json",
        "note": "Retained repository GPL-3.0 license is not assumed to license underlying fantasy data; verify redistribution terms before publishing",
    }


def loader_for(family, stem, repo):
    static = {
        "schedules": ("games", "load_schedules"),
        "teams": ("teams_colors_logos", "load_teams"),
        "players": ("players", "load_players"),
        "combine": ("combine", "load_combine"),
        "draft_picks": ("draft_picks", "load_draft_picks"),
        "contracts": ("historical_contracts", "load_contracts"),
        "officials": ("officials", "load_officials"),
        "trades": ("trades", "load_trades"),
    }
    if family in static and stem == static[family][0]:
        return static[family][1], {}
    seasonal = {
        "rosters": ("roster", "load_rosters"),
        "weekly_rosters": ("roster_weekly", "load_rosters_weekly"),
        "pbp": ("play_by_play", "load_pbp"),
        "depth_charts": ("depth_charts", "load_depth_charts"),
        "injuries": ("injuries", "load_injuries"),
        "snap_counts": ("snap_counts", "load_snap_counts"),
        "ftn_charting": ("ftn_charting", "load_ftn_charting"),
        "pbp_participation": ("pbp_participation", "load_participation"),
    }
    if family in seasonal:
        prefix, func = seasonal[family]
        m = re.fullmatch(re.escape(prefix) + r"_(\d{4})", stem)
        if m:
            return func, {"seasons": int(m[1])}
    m = re.fullmatch(r"stats_(player|team)_(week|reg|post|regpost)_(\d{4})", stem)
    if family in {"stats_player", "stats_team"} and m:
        return f"load_{m[1]}_stats", {
            "seasons": int(m[3]),
            "summary_level": "reg+post" if m[2] == "regpost" else m[2],
        }
    m = re.fullmatch(r"ngs_(passing|receiving|rushing)", stem)
    if family == "nextgen_stats" and m:
        return "load_nextgen_stats", {"stat_type": m[1], "seasons": "FROM_SOURCE"}
    m = re.fullmatch(r"advstats_(week|season)_(pass|rush|rec|def)(?:_(\d{4}))?", stem)
    if family == "pfr_advstats" and m:
        return "load_pfr_advstats", {
            "stat_type": m[2],
            "summary_level": m[1],
            "seasons": int(m[3]) if m[3] else "FROM_SOURCE",
        }
    m = re.fullmatch(r"ep_(weekly|pbp_pass|pbp_rush)_(\d{4})", stem)
    if repo == "ffopportunity" and m:
        return "load_ff_opportunity", {
            "stat_type": m[1],
            "seasons": int(m[2]),
            "model_version": family.removesuffix("-data"),
        }
    return None, {}


def make_plan():
    jobs, excluded = [], []
    for repo in ["nflverse-data", "ffopportunity"]:
        pages = json.loads((OUT / "metadata" / f"{repo}-releases.json").read_text())
        for release in [r for page in pages for r in page]:
            family = release["tag_name"]
            names = {a["name"] for a in release["assets"]}
            for a in release["assets"]:
                name = a["name"]
                rds_only = name.endswith(".rds") and not any(
                    name[:-4] + ext in names for ext in (".parquet", ".csv")
                )
                is_data = (
                    name.endswith(".parquet")
                    or (name.endswith(".csv") and name[:-4] + ".parquet" not in names)
                    or rds_only
                )
                if not is_data or family == "test":
                    excluded.append(
                        {
                            "url": a["browser_download_url"],
                            "reason": "internal test"
                            if family == "test"
                            else "alternate serialization, model artifact or timestamp; dataset Parquet/CSV selected instead",
                        }
                    )
                    continue
                stem = Path(name).stem
                loader, kwargs = loader_for(family, stem, repo)
                if rds_only:
                    loader, kwargs = None, {}
                jobs.append(
                    {
                        "id": f"{repo}--{family}--{stem}",
                        "repository": repo,
                        "family": family,
                        "name": name,
                        "url": a["browser_download_url"],
                        "expected_bytes": a["size"],
                        "expected_digest": a.get("digest"),
                        "asset_id": a["id"],
                        "source_updated_at": a["updated_at"],
                        "release_url": release["html_url"],
                        "release_description": release.get("body"),
                        "loader": loader,
                        "kwargs": kwargs,
                        "exception": None
                        if loader
                        else (
                            "RDS-only published asset unsupported by nflreadpy; anonymous streaming transport plus rdata.read_rds, no R code execution"
                            if rds_only
                            else "No corresponding public nflreadpy load function for this published asset; use cloned NflverseDownloader.download"
                        ),
                        "license": license_info(family, repo),
                    }
                )
    tree = json.loads((OUT / "metadata/dynastyprocess-tree.json").read_text())
    revision_file = OUT / "metadata/dynastyprocess-revision.json"
    revision = (
        json.loads(revision_file.read_text())["commit"]
        if revision_file.exists()
        else "master"
    )
    if tree.get("truncated"):
        raise RuntimeError("Truncated DynastyProcess inventory")
    wanted = {
        "db_playerids.csv": ("load_ff_playerids", {}),
        "db_fpecr_latest.csv": ("load_ff_rankings", {"type": "draft"}),
        "fp_latest_weekly.csv": ("load_ff_rankings", {"type": "week"}),
        "db_fpecr.parquet": ("load_ff_rankings", {"type": "all"}),
    }
    for a in tree["tree"]:
        name = a["path"].removeprefix("files/")
        if name not in wanted:
            continue
        loader, kwargs = wanted[name]
        jobs.append(
            {
                "id": f"dynastyprocess--fantasy--{Path(name).stem}",
                "repository": "dynastyprocess",
                "family": "fantasy",
                "name": name,
                "url": f"https://github.com/dynastyprocess/data/raw/master/files/{name}",
                "download_url": f"https://github.com/dynastyprocess/data/raw/{revision}/files/{name}",
                "transport_note": "Public source pinned to inventoried commit; loader still selects the dataset",
                "expected_bytes": a.get("size"),
                "git_blob_sha": a["sha"],
                "loader": loader,
                "kwargs": kwargs,
                "exception": None,
                "license": license_info("fantasy", "dynastyprocess"),
            }
        )

    def key(j):
        return (
            CORE.index(j["family"]) if j["family"] in CORE else 99,
            j["repository"],
            j["family"],
            j["name"],
        )

    jobs.sort(key=key)
    # Make core schemas available before historical sweeps. Seasons come only from names.
    first = []
    for family in CORE:
        candidates = [
            j
            for j in jobs
            if j["family"] == family
            and (family not in {"stats_player", "stats_team"} or "_week_" in j["name"])
        ]
        if candidates:
            first.append(max(candidates, key=lambda j: j["name"]))
    ids = {j["id"] for j in first}
    jobs = first + [j for j in jobs if j["id"] not in ids]
    dump(
        OUT / "plan.json",
        {
            "created_at": now(),
            "scope": "All public tabular nflverse-data release families and ffopportunity published data versions, plus all nflreadpy fantasy loader variants. Alternate formats and test/model artifacts excluded; unrelated DynastyProcess archive files are outside loader scope.",
            "source_bytes": sum(j.get("expected_bytes") or 0 for j in jobs),
            "jobs": jobs,
            "excluded": excluded,
            "restricted_sources": [
                {
                    "source": "Direct NFL Shield/NGS, subscription FTN, or other authenticated provider endpoints",
                    "status": "excluded; only anonymously accessible published nflverse datasets requested; no credentials or access-control bypass",
                }
            ],
        },
    )
    return jobs


def source_identity(job):
    """A mutable release URL is not a version: compare inventory metadata."""
    identity = {key: job.get(key) for key in (
        "asset_id", "expected_bytes", "expected_digest", "source_updated_at", "git_blob_sha"
    )}
    # A Git tree blob hash identifies file contents across repository commits.
    # Unrelated commits must not force a re-download of unchanged fantasy files.
    identity["download_url"] = None if job.get("git_blob_sha") else job.get("download_url")
    return identity


def current_record(record, job):
    return source_identity(record) == source_identity(job)


class RawTransport:
    def __init__(self, jobs, max_bytes):
        import requests

        self.jobs = {j["url"]: j for j in jobs}
        self.session = requests.Session()
        self.session.trust_env = False  # no .netrc or ambient auth/proxy credentials
        self.max_bytes = max_bytes
        self.events = []

    def read(self, url, **kwargs):
        import polars as pl

        if url not in self.jobs:
            raise RuntimeError(
                f"Loader requested a URL absent from public inventory: {url}"
            )
        job = self.jobs[url]
        raw = OUT / "sources" / job["repository"] / job["family"] / job["name"]
        receipt = raw.with_name(raw.name + ".json")
        info = json.loads(receipt.read_text()) if receipt.exists() else None
        if info and info.get("status") == "authorization_denied":
            raise PermissionError(
                f"Recorded HTTP {info['http_status']}; not retrying {url}"
            )
        if (info and info.get("source_identity") == source_identity(job)
                and raw.exists() and info.get("sha256") == sha(raw)):
            self.events.append({**info, "cache_reused": True})
        else:
            if (job.get("expected_bytes") or 0) > self.max_bytes:
                raise RuntimeError(
                    f"Asset exceeds {self.max_bytes}-byte per-file bound"
                )
            if shutil.disk_usage(OUT).free < 2 * 1024**3:
                raise RuntimeError("Less than 2 GiB free; resumable disk-space stop")
            raw.parent.mkdir(parents=True, exist_ok=True)
            part = raw.with_name(raw.name + ".part")
            info = {
                "url": url,
                "download_url": job.get("download_url", url),
                "retrieved_at": now(),
                "path": str(raw.relative_to(OUT)),
                "source_identity": source_identity(job),
            }
            try:
                with self.session.get(
                    job.get("download_url", url),
                    stream=True,
                    timeout=(15, 90),
                    headers={"User-Agent": "nflreadpy-raw-backfill/1.0"},
                ) as response:
                    info.update(
                        http_status=response.status_code,
                        etag=response.headers.get("ETag"),
                        last_modified=response.headers.get("Last-Modified"),
                    )
                    # Do not persist expiring signed redirect URLs or any credentials.
                    if response.status_code in (401, 403):
                        info["status"] = "authorization_denied"
                        dump(receipt, info)
                    if response.status_code >= 400:
                        raise RuntimeError(
                            f"HTTP {response.status_code} for public source {url}"
                        )
                    n = 0
                    digest = hashlib.sha256()
                    with part.open("wb") as f:
                        for chunk in response.iter_content(1024 * 1024):
                            n += len(chunk)
                            if n > self.max_bytes:
                                raise RuntimeError(
                                    "Stream exceeded per-file byte bound"
                                )
                            f.write(chunk)
                            digest.update(chunk)
                        f.flush()
                        os.fsync(f.fileno())
                    info.update(bytes=n, sha256=digest.hexdigest())
                    expected = job.get("expected_digest")
                    if expected and expected != "sha256:" + info["sha256"]:
                        raise ValueError(
                            "Source checksum changed from release inventory; rediscover before retry"
                        )
                    if (
                        job.get("expected_bytes") is not None
                        and n != job["expected_bytes"]
                    ):
                        raise ValueError(
                            "Source size changed from inventory; rediscover before retry"
                        )
                    if raw.exists() and receipt.exists():
                        previous = json.loads(receipt.read_text())
                        old_hash = sha(raw)
                        archive = OUT / "source-history" / job["id"] / old_hash
                        archive.mkdir(parents=True, exist_ok=True)
                        # Archive before atomic replacement; never lose prior source evidence.
                        shutil.copyfile(raw, archive / job["name"])
                        dump(archive / "receipt.json", previous)
                    part.replace(raw)
                    info["status"] = "downloaded"
                    dump(receipt, info)
            except Exception as e:
                info["error"] = str(e)
                self.events.append(info)
                raise
            self.events.append(info)
        if raw.suffix == ".parquet":
            return pl.read_parquet(raw)
        if raw.suffix == ".rds":
            import pandas as pd
            import rdata

            with warnings.catch_warnings(record=True) as notices:
                warnings.simplefilter("once")
                obj = rdata.read_rds(raw)
            self.events[-1]["parse_warnings"] = sorted(
                {str(w.message) for w in notices}
            )
            if not isinstance(obj, pd.DataFrame):
                raise TypeError(
                    f"RDS object is {type(obj).__name__}, not a dataframe; original bytes retained, no invented tabular conversion"
                )
            nested_columns = []
            nested_rows = {}
            for column in obj.select_dtypes(include="object"):
                if any(isinstance(value, pd.DataFrame) for value in obj[column]):
                    nested_columns.append(column)
                    nested_rows[column] = sum(
                        len(value)
                        for value in obj[column]
                        if isinstance(value, pd.DataFrame)
                    )
                    obj[column] = obj[column].map(
                        lambda value: (
                            value.to_dict(orient="records")
                            if isinstance(value, pd.DataFrame)
                            else value
                        )
                    )
            if nested_columns:
                self.events[-1]["serialization_note"] = (
                    "RDS dataframe-valued cells serialized as Parquet lists of structs; "
                    "original column values and nested row order retained; R row names remain in source bytes"
                )
                self.events[-1]["nested_columns"] = nested_columns
                self.events[-1]["nested_row_counts"] = nested_rows
            result = pl.from_pandas(obj)
            for column, count in nested_rows.items():
                if result[column].list.len().sum() != count:
                    raise ValueError(f"Nested row count mismatch: {column}")
            return result
        return pl.read_csv(
            raw, null_values=["NA", "NULL", ""], infer_schema_length=None
        )


def write_frame(job, df):
    import polars as pl

    base = OUT / "parquet" / job["repository"] / job["family"] / Path(job["name"]).stem
    schema = {k: str(v) for k, v in df.schema.items()}
    # Keep original columns/types; partition only by an existing season/year column.
    season_col = next(
        (c for c in ("season", "year", "draft_year") if c in df.columns), None
    )
    seasons = (
        sorted(df[season_col].drop_nulls().unique().to_list()) if season_col else []
    )
    groups = seasons + ([None] if season_col and df[season_col].null_count() else [])
    outputs = []
    for season in groups if groups else [None]:
        part = (
            df
            if not season_col
            else df.filter(
                pl.col(season_col).is_null()
                if season is None
                else pl.col(season_col) == season
            )
        )
        path = (
            base
            / (f"{season_col}={season}" if season_col else "unpartitioned")
            / "data.parquet"
        )
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".parquet.tmp")
        part.write_parquet(tmp, compression="zstd")
        with tmp.open("rb") as f:
            os.fsync(f.fileno())
        tmp.replace(path)
        outputs.append(
            {
                "path": str(path.relative_to(OUT)),
                "rows": part.height,
                "bytes": path.stat().st_size,
                "sha256": sha(path),
                "partition_value": season,
                "season": season if season_col == "season" else None,
            }
        )
    result = {
        "rows": df.height,
        "columns": df.width,
        "schema": schema,
        "partition_column": season_col,
        "partition_values": seasons,
        "seasons": seasons if season_col == "season" else [],
        "outputs": outputs,
    }
    sample = OUT / "schemas" / f"{job['id']}.json"
    dump(
        sample,
        {
            "id": job["id"],
            "source_url": job["url"],
            **{k: v for k, v in result.items() if k != "outputs"},
            "sample_rows": df.head(3).to_dicts(),
        },
    )
    return result


def intact(record):
    outputs = record.get("outputs", [])
    if not outputs:
        return False
    return all(
        (OUT / o["path"]).exists() and sha(OUT / o["path"]) == o["sha256"]
        for o in outputs
    )


def summarize(jobs):
    records = []
    for job in jobs:
        path = OUT / "records" / f"{job['id']}.json"
        record = json.loads(path.read_text()) if path.exists() else None
        if record and not current_record(record, job):
            record = {**record, "status": "stale"}
        records.append(record or {"id": job["id"], "status": "pending", "family": job["family"], "url": job["url"]})
    counts = dict(collections.Counter(r["status"] for r in records))
    summary = {
        "updated_at": now(),
        "counts": counts,
        "planned_assets": len(jobs),
        "rows": sum(r.get("rows", 0) for r in records if r["status"] == "complete"),
        "output_bytes": sum(
            o["bytes"]
            for r in records
            if r["status"] == "complete"
            for o in r["outputs"]
        ),
        "records": records,
    }
    path = OUT / "manifest.json"
    previous = json.loads(path.read_text()) if path.exists() else None
    if previous and {k: v for k, v in previous.items() if k != "updated_at"} == {k: v for k, v in summary.items() if k != "updated_at"}:
        summary["updated_at"] = previous["updated_at"]
    else:
        dump(path, summary)
    return {k: v for k, v in summary.items() if k != "records"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--discover", action="store_true")
    parser.add_argument("--max-assets", type=int, default=25)
    parser.add_argument("--max-file-mib", type=int, default=256)
    parser.add_argument("--retry-failed", action="store_true")
    parser.add_argument("--plan-only", action="store_true")
    args = parser.parse_args()
    if args.max_assets < 1 or args.max_file_mib < 1:
        parser.error("bounds must be positive")
    OUT.mkdir(parents=True, exist_ok=True)
    lock = (OUT / ".lock").open("w")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    run = {
        "pid": os.getpid(),
        "started_at": now(),
        "command": sys.argv,
        "status": "running",
        "max_assets": args.max_assets,
        "max_file_mib": args.max_file_mib,
    }
    dump(OUT / "current-run.json", run)
    if args.discover:
        discover()
    jobs = make_plan()
    print(
        json.dumps(
            {
                "planned_assets": len(jobs),
                "source_bytes": sum(j.get("expected_bytes") or 0 for j in jobs),
            }
        ),
        flush=True,
    )
    if args.plan_only:
        print(json.dumps(summarize(jobs)), flush=True)
        dump(
            OUT / "current-run.json",
            {**run, "status": "plan_complete", "finished_at": now(), "exit_code": 0},
        )
        return 0
    import nflreadpy as nfl
    from nflreadpy.config import DataFormat, update_config
    from nflreadpy.downloader import get_downloader

    if not Path(nfl.__file__).resolve().is_relative_to(CLONE.resolve()):
        raise RuntimeError("Must use the cloned nflreadpy package")
    update_config(cache_mode="off", timeout=90, verbose=False)
    downloader = get_downloader()
    transport = RawTransport(jobs, args.max_file_mib * 1024 * 1024)
    downloader._download_file = transport.read
    attempted = failures = 0
    for job in jobs:
        path = OUT / "records" / f"{job['id']}.json"
        old = json.loads(path.read_text()) if path.exists() else None
        if old and old["status"] == "complete" and current_record(old, job) and intact(old):
            continue
        if old and old["status"] == "authorization_denied":
            continue
        if old and old["status"] == "failed" and not args.retry_failed:
            continue
        if attempted >= args.max_assets:
            break
        attempted += 1
        transport.events = []
        if old and current_record(old, job):
            for retrieval in old.get("retrievals", []):
                raw_path = OUT / retrieval.get("path", "")
                receipt_path = raw_path.with_name(raw_path.name + ".json")
                if receipt_path.exists():
                    previous = json.loads(receipt_path.read_text())
                    if previous.get("sha256") == retrieval.get("sha256") and "source_identity" not in previous:
                        dump(receipt_path, {**previous, "source_identity": source_identity(job)})
        if old:
            archive = OUT / "record-history" / job["id"] / (old.get("finished_at", "unfinished").replace(":", "-"))
            dump(archive.with_suffix(".json"), old)
        record = {
            **job,
            "started_at": now(),
            "status": "running",
            "attempt": (old or {}).get("attempt", 0) + 1,
        }
        dump(path, record)
        print(f"START {attempted}/{args.max_assets} {job['id']}", flush=True)
        frame = None
        try:
            kwargs = dict(job["kwargs"])
            if kwargs.get("seasons") == "FROM_SOURCE":
                source = transport.read(job["url"])
                kwargs["seasons"] = sorted(
                    source["season"].drop_nulls().unique().to_list()
                )
                del source
            record["actual_kwargs"] = kwargs
            if job["loader"]:
                frame = getattr(nfl, job["loader"])(**kwargs)
            elif job["name"].endswith(".rds"):
                frame = transport.read(job["url"])
            else:
                path_arg = (
                    job["family"] + "/" if job["repository"] != "dynastyprocess" else ""
                ) + job["name"]
                frame = downloader.download(
                    job["repository"],
                    path_arg,
                    format=DataFormat.CSV
                    if job["name"].endswith(".csv")
                    else DataFormat.PARQUET,
                )
            record.update(write_frame(job, frame))
            record["status"] = "complete"
            if job["loader"] == "load_schedules":
                record["loader_transform"] = (
                    "nflreadpy normalizes unsupported roof values to null; exact unmodified source retained under sources/"
                )
            print(
                f"OK {job['id']} rows={frame.height} columns={frame.width}", flush=True
            )
        except Exception as e:  # noqa: BLE001 -- persist per-asset failures, then continue
            denied = isinstance(e, PermissionError) or any(
                x.get("http_status") in (401, 403) for x in transport.events
            )
            record.update(
                status="authorization_denied" if denied else "failed",
                error_type=type(e).__name__,
                error=str(e),
            )
            failures += 1
            print(f"FAIL {job['id']}: {type(e).__name__}: {e}", flush=True)
        finally:
            record["retrievals"] = transport.events
            record["finished_at"] = now()
            dump(path, record)
            with (OUT / "progress.jsonl").open("a") as f:
                f.write(
                    json.dumps(
                        {
                            "id": job["id"],
                            "status": record["status"],
                            "at": record["finished_at"],
                        }
                    )
                    + "\n"
                )
                f.flush()
                os.fsync(f.fileno())
            summarize(jobs)
            del frame
            gc.collect()
        time.sleep(0.1)
    print(
        json.dumps(
            {
                **summarize(jobs),
                "attempted_this_run": attempted,
                "failures_this_run": failures,
            }
        ),
        flush=True,
    )
    exit_code = 1 if failures else 0
    dump(
        OUT / "current-run.json",
        {
            **run,
            "status": "finished",
            "finished_at": now(),
            "attempted": attempted,
            "failures": failures,
            "exit_code": exit_code,
        },
    )
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
