import { createConnection } from "../motherduck";
import { STAGE } from "./sql";
/** Read-only scheduler hint. The transactional importer fences competing invocations. */
export async function nextHistoricalSeason(): Promise<number> {
  return createConnection()(async (client, database) => {
    if (database !== "my_db") return 1922;
    const exists = await client.query(
      `SELECT count(*) AS count FROM duckdb_tables() WHERE database_name='my_db' AND schema_name='football_staging' AND table_name='checkpoints'`,
    );
    if (Number(exists.rows[0]?.count) !== 1) return 1922;
    const row = (
      await client.query(
        `SELECT year FROM generate_series(1922,$1::INTEGER) t(year)
      WHERE (SELECT count(*) FROM ${STAGE}.checkpoints c WHERE c.season=t.year AND c.complete)=0
         OR (SELECT count(*) FROM ${STAGE}.checkpoints c WHERE c.season=t.year AND c.complete)<3
      ORDER BY year LIMIT 1`,
        [new Date().getUTCFullYear() - 2],
      )
    ).rows[0];
    return Number(row?.year ?? 1922);
  });
}
