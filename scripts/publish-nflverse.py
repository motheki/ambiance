#!/usr/bin/env python3
"""Publish a validated local snapshot to my_db, preserving unrelated schemas.

Dry run by default. With --apply --confirm-database my_db, bulk-copies tables to a uniquely
named temporary MotherDuck database, verifies every table count, then replaces
the owned tables together in one transaction. The old serving snapshot remains
visible until COMMIT. The temporary database is removed on success or failure.
"""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import uuid

ROOT = Path(__file__).resolve().parents[1]
SCHEMAS = {"football_raw", "football_staging", "football_analytics", "nflverse_raw", "nflverse_meta"}


def ident(value):
    return '"' + value.replace('"', '""') + '"'


def literal(value):
    return "'" + str(value).replace("'", "''") + "'"


def sha(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def read_publication(pointer_path):
    pointer = json.loads(pointer_path.read_text())
    database = Path(pointer["database"]).resolve()
    validation = Path(pointer["validation"]).resolve()
    if not database.is_relative_to(ROOT / "data") or not validation.is_relative_to(database.parent):
        raise ValueError("Publication files must be inside the workspace data directory")
    receipt = json.loads(validation.read_text())
    if receipt["status"] != "passed" or receipt["publication"] != pointer["publication"]:
        raise ValueError("Publication has not passed validation")
    if sha(database) != receipt["database_sha256"] or receipt["database_sha256"] != pointer["database_sha256"]:
        raise ValueError("Publication database checksum mismatch")
    tables = receipt["tables"] + [{"schema_name": "nflverse_meta", "table_name": "publications", "rows": 1}]
    if any(t["schema_name"] not in SCHEMAS or not re.fullmatch(r"[a-z0-9_]+", t["table_name"]) for t in tables):
        raise ValueError("Unexpected table in owned publication")
    return database, receipt, tables


def table_ref(database, table):
    return ".".join(map(ident, [database, table["schema_name"], table["table_name"]]))


def current_publication(db):
    exists = db.execute("SELECT count(*) FROM duckdb_tables() WHERE database_name='my_db' AND schema_name='nflverse_meta' AND table_name='publications'").fetchone()[0]
    if not exists:
        return None
    rows = db.execute("SELECT publication, validation FROM my_db.nflverse_meta.publications").fetchall()
    if len(rows) != 1:
        raise ValueError("Expected exactly one current publication")
    return rows[0][0], json.loads(rows[0][1])


def check_publication_fence(expected, current, receipt):
    if current != expected:
        raise ValueError("Publication changed during upload; refusing to overwrite another publisher")
    previous_stamp = current[1].get("source_retrieved_at") if current else None
    next_stamp = receipt.get("source_retrieved_at")
    if previous_stamp and (not next_stamp or dt.datetime.fromisoformat(next_stamp) < dt.datetime.fromisoformat(previous_stamp)):
        raise ValueError("Refusing to replace newer source data with an older local snapshot")


def reusable_raw_tables(previous, receipt, tables):
    """Reuse immutable raw inputs only when their complete source fingerprints match.

    Fingerprints include the raw model version, asset IDs, relative source paths,
    Parquet hashes, sizes and row counts. Serving/metadata tables always rebuild.
    Older receipts without fingerprints deliberately perform a full upload.
    """
    if not previous:
        return set()
    old = previous.get("raw_table_fingerprints", {})
    new = receipt.get("raw_table_fingerprints", {})
    counts = {t["table_name"]: t["rows"] for t in previous.get("tables", [])
              if t["schema_name"] == "nflverse_raw"}
    return {t["table_name"] for t in tables
            if t["schema_name"] == "nflverse_raw"
            and isinstance(new.get(t["table_name"]), str)
            and re.fullmatch(r"[a-f0-9]{64}", new[t["table_name"]])
            and old.get(t["table_name"]) == new[t["table_name"]]
            and counts.get(t["table_name"]) == t["rows"]}


def upload_table(db, stage, table):
    source = table_ref("local_snapshot", table)
    target = table_ref(stage, table)
    # The very wide all-history PBP table can exceed reliable native transfer
    # sizes even when uploaded alone. Raw tables are immutable fresh CTAS outputs;
    # check their dense physical row IDs before splitting them into bounded loads.
    if table["schema_name"] == "nflverse_raw" and table["rows"] > 100_000:
        named_rowid = db.execute("SELECT count(*) FROM duckdb_columns() WHERE database_name='local_snapshot' AND schema_name='nflverse_raw' AND table_name=? AND column_name='rowid'", [table["table_name"]]).fetchone()[0]
        if not named_rowid:
            minimum, maximum = db.execute(f"SELECT min(rowid),max(rowid) FROM {source}").fetchone()
            if minimum == 0 and maximum == table["rows"] - 1:
                db.execute(f"CREATE TABLE {target} AS SELECT * FROM {source} LIMIT 0")
                for start in range(0, table["rows"], 50_000):
                    end = min(start + 50_000, table["rows"])
                    db.execute(f"INSERT INTO {target} SELECT * FROM {source} WHERE rowid>={start} AND rowid<{end}")
                    print(f"Uploaded chunk: {table['table_name']} {end:,}/{table['rows']:,} rows", flush=True)
                return
    db.execute(f"CREATE TABLE {target} AS SELECT * FROM {source}")


def publish(database, receipt, tables):
    import duckdb
    token = os.environ.get("AMBIANCE_MOTHERDUCK_TOKEN") or os.environ.get("motherduck_token")
    if not token:
        raise SystemExit("AMBIANCE_MOTHERDUCK_TOKEN is required")
    # The token is never placed in a SQL string, connection URI, argument or log.
    os.environ["motherduck_token"] = token
    stage = "ambiance_upload_" + uuid.uuid4().hex
    db = duckdb.connect("md:my_db?connection_timeout=60s")
    db.execute("SET threads=1")
    created = False
    try:
        expected = current_publication(db)
        check_publication_fence(expected, expected, receipt)
        if expected:
            if expected[0] == receipt["publication"]:
                for table in tables:
                    count = db.execute(f"SELECT count(*) FROM {table_ref('my_db', table)}").fetchone()[0]
                    if count != table["rows"]:
                        raise ValueError("Published table count changed despite matching publication ID")
                print("Already published and all table counts verified", flush=True)
                return
        else:
            # Initial upload is additive. Refuse to take ownership of unrelated data.
            for schema in SCHEMAS:
                if db.execute("SELECT count(*) FROM duckdb_tables() WHERE database_name='my_db' AND schema_name=?", [schema]).fetchone()[0]:
                    raise ValueError(f"Existing unowned tables in {schema}; publication refused")
        reusable = reusable_raw_tables(expected[1] if expected else None, receipt, tables)
        # Check physical existence/count before relying on a previous receipt.
        # A missing or changed table is repaired from the validated local input.
        if reusable:
            present = {r[0] for r in db.execute("SELECT table_name FROM duckdb_tables() WHERE database_name='my_db' AND schema_name='nflverse_raw'").fetchall()}
            reusable.intersection_update(present)
            for table in tables:
                if table["schema_name"] == "nflverse_raw" and table["table_name"] in reusable:
                    if db.execute(f"SELECT count(*) FROM {table_ref('my_db', table)}").fetchone()[0] != table["rows"]:
                        reusable.remove(table["table_name"])
        upload_tables = [t for t in tables if t["schema_name"] != "nflverse_raw" or t["table_name"] not in reusable]
        print(f"Publishing {receipt['assets']} assets / {receipt['raw_rows']:,} raw rows; reusing {len(reusable)} unchanged raw tables", flush=True)
        # Hybrid CTAS transfers bounded tables instead of streaming the entire
        # database file. Serial transfer avoids the large-file gRPC upload path.
        db.execute(f"ATTACH {literal(database)} AS local_snapshot (READ_ONLY)")
        db.execute(f"CREATE DATABASE {ident(stage)}")
        created = True
        print(f"Temporary upload database: {stage}", flush=True)
        for schema in sorted(SCHEMAS):
            db.execute(f"CREATE SCHEMA {ident(stage)}.{ident(schema)}")
        for index, table in enumerate(upload_tables, 1):
            upload_table(db, stage, table)
            count = db.execute(f"SELECT count(*) FROM {table_ref(stage, table)}").fetchone()[0]
            if count != table["rows"]:
                raise ValueError(f"Uploaded row count mismatch: {table['schema_name']}.{table['table_name']}")
            print(f"Uploaded {index}/{len(upload_tables)}: {table['schema_name']}.{table['table_name']} ({count:,} rows)", flush=True)
        # All writes in this transaction target only my_db, while reads use the
        # already-uploaded remote stage. Failed COMMIT is never blindly replayed.
        db.execute("BEGIN TRANSACTION")
        try:
            check_publication_fence(expected, current_publication(db), receipt)
            for schema in sorted(SCHEMAS):
                db.execute(f"CREATE SCHEMA IF NOT EXISTS my_db.{ident(schema)}")
            for index, table in enumerate(upload_tables, 1):
                db.execute(f"CREATE OR REPLACE TABLE {table_ref('my_db', table)} AS SELECT * FROM {table_ref(stage, table)}")
                if index % 10 == 0 or index == len(upload_tables):
                    print(f"Prepared {index}/{len(upload_tables)} tables in the publication transaction", flush=True)
            for index, table in enumerate(tables, 1):
                count = db.execute(f"SELECT count(*) FROM {table_ref('my_db', table)}").fetchone()[0]
                if count != table["rows"]:
                    raise ValueError("Serving transaction row counts do not reconcile")
                if index % 25 == 0 or index == len(tables):
                    print(f"Verified {index}/{len(tables)} publication table counts", flush=True)
            db.execute("COMMIT")
        except BaseException:
            try:
                db.execute("ROLLBACK")
            except Exception:
                pass
            raise
        print(json.dumps({"status": "published", "database": "my_db", "publication": receipt["publication"], "tables": len(tables), "reused_raw_tables": len(reusable), "uploaded_tables": len(upload_tables), "raw_rows": receipt["raw_rows"]}), flush=True)
    finally:
        try:
            if created:
                db.execute(f"DROP DATABASE {ident(stage)}")
        finally:
            db.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pointer", type=Path, default=ROOT / "data/nflverse-serving/CURRENT.json")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--confirm-database")
    args = parser.parse_args()
    database, receipt, tables = read_publication(args.pointer)
    if not args.apply:
        print(json.dumps({"dry_run": True, "database": "my_db", "publication": receipt["publication"], "tables": len(tables), "raw_rows": receipt["raw_rows"]}))
        return
    if args.confirm_database != "my_db":
        parser.error("--apply requires --confirm-database my_db")
    publish(database, receipt, tables)


if __name__ == "__main__":
    main()
