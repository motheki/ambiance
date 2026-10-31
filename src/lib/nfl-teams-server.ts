import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { atomic, createConnection } from "./motherduck";
import { STAGE } from "./football/sql";
import { NflError, validateNflSeason } from "./nflread";
import type { NflTeam } from "./nfl-types";

const operation = createConnection();

async function teams(season: number): Promise<NflTeam[]> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 900 });
  cacheTag("football");
  return operation((client, database) => {
    if (database !== "my_db") throw new NflError("INVALID_DATABASE");
    return atomic(client, async () => {
      const { rows } = await client.query(
        `SELECT payload FROM ${STAGE}.teams WHERE season=$1 ORDER BY id LIMIT 65`,
        [season],
      );
      if (rows.length > 64) throw new NflError("PROJECTION_LIMIT");
      return rows.map((row) =>
        typeof row.payload === "string"
          ? (JSON.parse(row.payload) as NflTeam)
          : (row.payload as NflTeam),
      );
    });
  });
}

export async function getNflTeams(season: number) {
  return teams(validateNflSeason(season));
}
