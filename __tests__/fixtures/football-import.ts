// Synthetic import batches and an in-memory SQL recorder, not actual NFL data.
// Importing these helpers registers no tests and opens no database connections.
import type { SqlClient } from "../../src/lib/motherduck";
import type { ImportBatch } from "../../src/lib/football/ingest";
import { parseSummary } from "../../src/lib/football/parse";
import { summary } from "./football";

export function batch(): ImportBatch {
  return {
    runId: "run1",
    startedAt: "2026-10-31T00:00:00Z",
    observedAt: "2026-10-31T00:00:00Z",
    season: 2025,
    seasonType: 2,
    expected: 1,
    indexIds: ["401"],
    status: "complete",
    documents: [
      {
        url: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=401",
        retrievedAt: "2026-10-31T00:00:00Z",
        hash: "test",
        status: 200,
        payload: summary(),
      },
    ],
    games: [parseSummary(summary(), 2025, 2, "401")],
    teams: [],
    roster: [],
    validations: [],
    checkpoint: {
      season: 2025,
      seasonType: 2,
      indexHash: "hash",
      nextOffset: 1,
      complete: true,
    },
    capabilities: [],
  };
}
export function fake(fail?: (sql: string) => boolean) {
  const statements: { sql: string; values?: unknown[] }[] = [];
  const client: SqlClient = {
    connect: async () => {},
    end: async () => {},
    query: async (sql, values) => {
      statements.push({ sql, values });
      if (fail?.(sql)) throw new Error("synthetic failure with secret");
      return {
        rows: sql.includes("RETURNING epoch")
          ? [{ epoch: 1 }]
          : sql.startsWith("SELECT\n") && sql.endsWith(" AS failures")
            ? [{ failures: 0 }]
            : sql.startsWith("SELECT count(*) AS conflicts")
              ? [{ conflicts: 0 }]
              : [],
      };
    },
  };
  return { client, statements };
}
