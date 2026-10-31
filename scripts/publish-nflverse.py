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
        print(f"Uploading {receipt['assets']} assets / {receipt['raw_rows']:,} raw rows", flush=True)
        # Hybrid CTAS transfers bounded tables instead of streaming the entire
        # database file. Serial transfer avoids the large-file gRPC upload path.
        db.execute(f"ATTACH {literal(database)} AS local_snapshot (READ_ONLY)")
        db.execute(f"CREATE DATABASE {ident(stage)}")
        created = True
        print(f"Temporary upload database: {stage}", flush=True)
        for schema in sorted(SCHEMAS):
            db.execute(f"CREATE SCHEMA {ident(stage)}.{ident(schema)}")
        for index, table in enumerate(tables, 1):
            db.execute(f"CREATE TABLE {table_ref(stage, table)} AS SELECT * FROM {table_ref('local_snapshot', table)}")
            count = db.execute(f"SELECT count(*) FROM {table_ref(stage, table)}").fetchone()[0]
            if count != table["rows"]:
                raise ValueError(f"Uploaded row count mismatch: {table['schema_name']}.{table['table_name']}")
            print(f"Uploaded {index}/{len(tables)}: {table['schema_name']}.{table['table_name']} ({count:,} rows)", flush=True)
        # All writes in this transaction target only my_db, while reads use the
        # already-uploaded remote stage. Failed COMMIT is never blindly replayed.
        db.execute("BEGIN TRANSACTION")
        try:
            check_publication_fence(expected, current_publication(db), receipt)
            for schema in sorted(SCHEMAS):
                db.execute(f"CREATE SCHEMA IF NOT EXISTS my_db.{ident(schema)}")
            for table in tables:
                db.execute(f"CREATE OR REPLACE TABLE {table_ref('my_db', table)} AS SELECT * FROM {table_ref(stage, table)}")
            for table in tables:
                count = db.execute(f"SELECT count(*) FROM {table_ref('my_db', table)}").fetchone()[0]
                if count != table["rows"]:
                    raise ValueError("Serving transaction row counts do not reconcile")
            db.execute("COMMIT")
        except BaseException:
            try:
                db.execute("ROLLBACK")
            except Exception:
                pass
            raise
        print(json.dumps({"status": "published", "database": "my_db", "publication": receipt["publication"], "tables": len(tables), "raw_rows": receipt["raw_rows"]}), flush=True)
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
