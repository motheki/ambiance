"""Offline regression checks for refresh identity and safe publication."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f"{name}.py")
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


backfill = module("backfill-nflverse")
publisher = module("publish-nflverse")


class RefreshTests(unittest.TestCase):
    def test_mutable_url_is_not_a_source_version(self):
        job = {"url": "https://example.org/players.parquet", "asset_id": 1, "expected_bytes": 5,
               "source_updated_at": "2026-10-30T00:00:00Z"}
        self.assertTrue(backfill.current_record(job, dict(job)))
        for key, value in [("source_updated_at", "2026-10-31T00:00:00Z"), ("asset_id", 2),
                           ("expected_digest", "sha256:new"), ("git_blob_sha", "new")]:
            self.assertFalse(backfill.current_record(job, {**job, key: value}))

    def test_unrelated_git_commit_does_not_refresh_identical_blob(self):
        old = {"git_blob_sha": "same", "expected_bytes": 5, "download_url": "https://example.org/old/file"}
        new = {**old, "download_url": "https://example.org/new/file"}
        self.assertTrue(backfill.current_record(old, new))

    def test_new_inventory_marks_complete_old_record_stale(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(backfill, "OUT", Path(directory)):
            old = {"id": "players", "family": "players", "url": "https://example.org/players", "asset_id": 1,
                   "status": "complete", "rows": 10, "outputs": [{"bytes": 100}]}
            backfill.dump(Path(directory) / "records/players.json", old)
            summary = backfill.summarize([{**old, "asset_id": 2}])
            self.assertEqual(summary["counts"], {"stale": 1})
            self.assertEqual(summary["rows"], 0)
            self.assertEqual(summary["output_bytes"], 0)

    def test_unchanged_inventory_preserves_manifest_fingerprint(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(backfill, "OUT", Path(directory)):
            job = {"id": "players", "family": "players", "url": "https://example.org/players", "asset_id": 1,
                   "status": "complete", "rows": 10, "outputs": [{"bytes": 100}]}
            backfill.dump(Path(directory) / "records/players.json", job)
            with patch.object(backfill, "now", return_value="first"):
                backfill.summarize([job])
            before = (Path(directory) / "manifest.json").read_bytes()
            with patch.object(backfill, "now", return_value="second"):
                backfill.summarize([job])
            self.assertEqual(before, (Path(directory) / "manifest.json").read_bytes())


class PublicationTests(unittest.TestCase):
    def test_only_identical_versioned_raw_inputs_can_be_reused(self):
        raw = {"schema_name": "nflverse_raw", "table_name": "players", "rows": 3}
        serving = {"schema_name": "football_analytics", "table_name": "players", "rows": 3}
        previous = {"raw_table_fingerprints": {"players": "a" * 64}, "tables": [raw]}
        next_receipt = {"raw_table_fingerprints": {"players": "a" * 64}}
        self.assertEqual(publisher.reusable_raw_tables(previous, next_receipt, [raw, serving]), {"players"})
        self.assertEqual(publisher.reusable_raw_tables(None, next_receipt, [raw]), set())
        self.assertEqual(publisher.reusable_raw_tables({"tables": [raw]}, next_receipt, [raw]), set())
        self.assertEqual(publisher.reusable_raw_tables(previous, {}, [raw]), set())
        self.assertEqual(publisher.reusable_raw_tables(previous, {"raw_table_fingerprints": {"players": "b" * 64}}, [raw]), set())
        self.assertEqual(publisher.reusable_raw_tables(previous, next_receipt, [{**raw, "rows": 4}]), set())

    def test_reused_raw_table_is_not_reuploaded_or_replaced(self):
        raw = {"schema_name": "nflverse_raw", "table_name": "players", "rows": 1}
        serving = {"schema_name": "football_analytics", "table_name": "players", "rows": 1}
        previous = ("previous", {"raw_table_fingerprints": {"players": "a" * 64}, "tables": [raw]})
        receipt = {"publication": "new", "assets": 1, "raw_rows": 1,
                   "raw_table_fingerprints": {"players": "a" * 64}}

        class Connection:
            def __init__(self):
                self.statements = []

            def execute(self, sql, params=None):
                self.statements.append(sql)
                return self

            def fetchone(self):
                return (1,)

            def fetchall(self):
                return [("players",)]

            def close(self):
                pass

        connection = Connection()
        with patch.dict(sys.modules, {"duckdb": SimpleNamespace(connect=lambda _: connection)}), \
                patch.dict(os.environ, {"AMBIANCE_MOTHERDUCK_TOKEN": "synthetic-test-token"}), \
                patch.object(publisher, "current_publication", return_value=previous):
            publisher.publish(Path("/synthetic.duckdb"), receipt, [raw, serving])
        writes = [sql for sql in connection.statements if sql.startswith(("CREATE TABLE", "CREATE OR REPLACE TABLE"))]
        self.assertEqual(len(writes), 2)
        self.assertTrue(all('"football_analytics"."players"' in sql for sql in writes))
        self.assertIn("COMMIT", connection.statements)
        self.assertTrue(any('"my_db"."nflverse_raw"."players"' in sql for sql in connection.statements if sql.startswith("SELECT count(*)")))

    def test_failed_upload_validation_cleans_stage_without_publishing(self):
        class Connection:
            def __init__(self):
                self.statements = []
                self.closed = False

            def execute(self, sql, params=None):
                self.statements.append(sql)
                return self

            def fetchone(self):
                # No existing publication; uploaded table deliberately fails its count.
                return (0,)

            def close(self):
                self.closed = True

        connection = Connection()
        with patch.dict(sys.modules, {"duckdb": SimpleNamespace(connect=lambda _: connection)}), \
                patch.dict(os.environ, {"AMBIANCE_MOTHERDUCK_TOKEN": "synthetic-test-token"}):
            with self.assertRaisesRegex(ValueError, "Uploaded row count mismatch"):
                publisher.publish(Path("/synthetic.duckdb"), {"assets": 1, "raw_rows": 1},
                                  [{"schema_name": "football_analytics", "table_name": "players", "rows": 1}])
        self.assertTrue(connection.closed)
        self.assertTrue(any(sql.startswith('DROP DATABASE "ambiance_upload_') for sql in connection.statements))
        self.assertFalse(any(sql in {"BEGIN TRANSACTION", "COMMIT"} or sql.startswith("CREATE OR REPLACE TABLE")
                             for sql in connection.statements))

    def test_concurrent_publication_is_not_overwritten(self):
        old = ("old", {"source_retrieved_at": "2026-10-30T00:00:00+00:00"})
        new = ("new", {"source_retrieved_at": "2026-10-31T00:00:00+00:00"})
        with self.assertRaisesRegex(ValueError, "changed during upload"):
            publisher.check_publication_fence(old, new, new[1])
        with self.assertRaisesRegex(ValueError, "changed during upload"):
            publisher.check_publication_fence(None, new, new[1])

    def test_old_local_snapshot_cannot_replace_newer_remote_data(self):
        current = ("current", {"source_retrieved_at": "2026-10-31T00:00:00+00:00"})
        with self.assertRaisesRegex(ValueError, "older local snapshot"):
            publisher.check_publication_fence(current, current, {"source_retrieved_at": "2026-10-30T00:00:00+00:00"})
        publisher.check_publication_fence(current, current, current[1])

    def test_tampered_local_database_is_rejected(self):
        # read_publication intentionally accepts files only under repository data/.
        with tempfile.TemporaryDirectory(dir=ROOT / "data") as directory:
            base = Path(directory)
            database = base / "my_db.duckdb"
            database.write_bytes(b"original")
            digest = publisher.sha(database)
            validation = base / "validation.json"
            validation.write_text(json.dumps({"status": "passed", "publication": "test", "database_sha256": digest,
                                              "tables": []}))
            pointer = base / "CURRENT.json"
            pointer.write_text(json.dumps({"publication": "test", "database": str(database), "validation": str(validation),
                                           "database_sha256": digest}))
            publisher.read_publication(pointer)
            database.write_bytes(b"tampered")
            with self.assertRaisesRegex(ValueError, "checksum mismatch"):
                publisher.read_publication(pointer)


if __name__ == "__main__":
    unittest.main()
