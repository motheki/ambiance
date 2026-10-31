"""Offline DuckDB proof that chunked bulk publication preserves every raw row."""
import importlib.util
from pathlib import Path
import unittest

import duckdb

spec = importlib.util.spec_from_file_location("publisher", Path(__file__).with_name("publish-nflverse.py"))
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)


class UploadTests(unittest.TestCase):
    def test_chunk_boundaries_preserve_rows_nulls_and_nested_values(self):
        with duckdb.connect(":memory:") as db:
            db.execute("ATTACH ':memory:' AS local_snapshot; ATTACH ':memory:' AS upload_stage")
            db.execute("CREATE SCHEMA local_snapshot.nflverse_raw; CREATE SCHEMA upload_stage.nflverse_raw")
            db.execute("CREATE TABLE local_snapshot.nflverse_raw.observations AS SELECT i,CASE WHEN i%7=0 THEN NULL ELSE 'value-'||i END AS label,json_object('id',i,'values',[i,i+1]) payload FROM range(150003) r(i)")
            publisher.upload_table(db, "upload_stage", {"schema_name": "nflverse_raw", "table_name": "observations", "rows": 150003})
            self.assertEqual(db.execute("SELECT count(*) FROM upload_stage.nflverse_raw.observations").fetchone()[0], 150003)
            for left, right in [("local_snapshot", "upload_stage"), ("upload_stage", "local_snapshot")]:
                self.assertEqual(db.execute(f"SELECT count(*) FROM (SELECT * FROM {left}.nflverse_raw.observations EXCEPT ALL SELECT * FROM {right}.nflverse_raw.observations)").fetchone()[0], 0)

    def test_named_rowid_column_is_data_not_a_pagination_cursor(self):
        with duckdb.connect(":memory:") as db:
            db.execute("ATTACH ':memory:' AS local_snapshot; ATTACH ':memory:' AS upload_stage")
            db.execute("CREATE SCHEMA local_snapshot.nflverse_raw; CREATE SCHEMA upload_stage.nflverse_raw")
            db.execute("CREATE TABLE local_snapshot.nflverse_raw.observations AS SELECT 1 AS rowid,i FROM range(100001) r(i)")
            publisher.upload_table(db, "upload_stage", {"schema_name": "nflverse_raw", "table_name": "observations", "rows": 100001})
            self.assertEqual(db.execute("SELECT count(*),count(DISTINCT i) FROM upload_stage.nflverse_raw.observations").fetchone(), (100001, 100001))


if __name__ == "__main__":
    unittest.main()
