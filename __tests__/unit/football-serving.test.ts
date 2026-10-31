import { expect, test } from "bun:test";
import { createNflStore } from "../../src/lib/nfl-store";
import { footballId, footballTeamId } from "../../src/lib/football/ids";
import { normalizePlayerSearch } from "../../src/lib/football/queries";
import { validateNflSeason } from "../../src/lib/nflread";
import type { SqlClient } from "../../src/lib/motherduck";
import { environment } from "../fixtures/environment";

const player = {
  id: "00-0033873",
  name: "Fixture Player",
  position: "QB",
  team: "12",
  season: 2025,
};
const team = {
  id: "12",
  name: "Kansas City",
  abbreviation: "KC",
  conference: null,
  division: null,
  logo: null,
};
const profile = {
  game: { id: "2025_01_KC_LAC" },
  teams: [],
  playerStats: [],
  teamStats: [],
  plays: [],
  sources: [],
};
function fixture(
  options: {
    ambiguous?: boolean;
    historical?: boolean;
    teamScoped?: boolean;
  } = {},
) {
  const calls: { sql: string; values?: unknown[] }[] = [];
  const client: SqlClient = {
    connect: async () => {},
    end: async () => {},
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.includes("duckdb_tables()"))
        return {
          rows: [
            {
              count: 1,
              tables: [
                "players",
                "player_aliases",
                "game_aliases",
                "player_enrichment",
                "season_catalog",
                ...(options.teamScoped ? ["team_players"] : []),
              ],
            },
          ],
        };
      if (sql.startsWith("SELECT DISTINCT season"))
        return { rows: [{ season: options.historical ? 1920 : 2025 }] };
      if (sql.includes(".player_aliases"))
        return {
          rows: options.ambiguous
            ? [{ player_id: "00-0033873" }, { player_id: "00-0033874" }]
            : [{ player_id: "00-0033873" }],
        };
      if (sql.includes(".game_aliases"))
        return {
          rows: options.ambiguous
            ? [{ game_id: "one" }, { game_id: "two" }]
            : [{ game_id: "2025_01_KC_LAC" }],
        };
      if (sql.startsWith("SELECT season,payload") && sql.includes(".players"))
        return {
          rows:
            values?.[0] === player.id
              ? [{ season: 2025, payload: player }]
              : [],
        };
      if (sql.startsWith("SELECT season,payload") && sql.includes(".teams"))
        return { rows: [{ season: 2025, payload: team }] };
      if (sql.startsWith("SELECT payload") && sql.includes(".teams"))
        return { rows: [{ payload: team }] };
      if (sql.startsWith("SELECT payload") && sql.includes(".team_players"))
        return { rows: [{ payload: { ...player, passingYards: 123 } }] };
      if (sql.startsWith("SELECT profile FROM"))
        return { rows: values?.[0] === profile.game.id ? [{ profile }] : [] };
      if (sql.includes(".player_enrichment"))
        return {
          rows: [
            {
              metrics: [
                {
                  category: "ngs_passing",
                  key: "epa",
                  label: "EPA",
                  value: 5,
                  displayValue: "5",
                },
              ],
              sources: [],
            },
          ],
        };
      if (sql.includes(".season_catalog"))
        return {
          rows: [
            {
              sources: [
                {
                  name: "nflverse rosters",
                  url: "https://example.test/rosters",
                  retrievedAt: "2026-11-01",
                  rows: 12,
                  license: "CC-BY-4.0",
                },
              ],
            },
          ],
        };
      return { rows: [] };
    },
  };
  return {
    store: createNflStore({ environment, clientFactory: () => client }),
    calls,
  };
}

test("directory reads omit player payloads and team directory omits game payloads", async () => {
  const f = fixture();
  const result = await f.store.getDirectory(2025, "teams");
  expect(result?.teams).toEqual([team]);
  expect(result?.games).toEqual([]);
  expect(
    f.calls.some(
      ({ sql }) => sql.startsWith("SELECT payload") && sql.includes(".players"),
    ),
  ).toBe(false);
  expect(
    f.calls.some(
      ({ sql }) => sql.startsWith("SELECT payload") && sql.includes(".games"),
    ),
  ).toBe(false);
  expect(f.calls.at(-1)?.sql).toBe("COMMIT");
});

test("historical roster-only seasons are selectable without invented game records", async () => {
  const f = fixture({ historical: true });
  const result = await f.store.getDirectory(1920, "games");
  expect(validateNflSeason(1920)).toBe(1920);
  expect(result?.season).toBe(1920);
  expect(result?.games).toEqual([]);
  expect(result?.sources[0].name).toBe("nflverse rosters");
  expect(
    f.calls.find(({ sql }) => sql.startsWith("SELECT DISTINCT season"))?.sql,
  ).toContain("season_catalog");
});

test("legacy aliases resolve to canonical player/game records, never arbitrarily pick collisions", async () => {
  const f = fixture();
  const p = await f.store.getPlayerProfile("3139477", 2026);
  expect(p?.player.id).toBe(player.id);
  expect(p?.seasonFallback).toEqual({ requested: 2026, selected: 2025 });
  expect(p?.metrics.find((m) => m.key === "epa")?.value).toBe(5);
  expect(p?.careerMetrics).toEqual([]);
  expect((await f.store.getGameProfile("401999"))?.game.id).toBe(
    profile.game.id,
  );
  expect(
    await fixture({ ambiguous: true }).store.getPlayerProfile("3139477"),
  ).toBeNull();
  expect(
    await fixture({ ambiguous: true }).store.getGameProfile("401999"),
  ).toBeNull();
});

test("team aliases and explicit missing-season fallback preserve team-specific history", async () => {
  const f = fixture();
  const p = await f.store.getTeamProfile("KC", 2026);
  expect(p?.team.id).toBe("12");
  expect(p?.seasons).toEqual([2025]);
  expect(p?.seasonFallback).toEqual({ requested: 2026, selected: 2025 });
  expect(
    f.calls.find(({ sql }) => sql.startsWith("SELECT season,payload"))?.values,
  ).toEqual(["12"]);
  const lookup = fixture();
  expect((await lookup.store.getTeam("KC", 2025))?.id).toBe("12");
  expect(
    lookup.calls.some(({ sql }) =>
      /player_metrics|game_players|team_metrics/.test(sql),
    ),
  ).toBe(false);
});

test("historical identifiers remain constrained and team filters accept historical clubs", () => {
  for (const id of [
    "pfr-BradTo00",
    "roster-abcdef0123456789abcd",
    "historical-P-P",
  ])
    expect(footballId(id)).toBe(id);
  expect(footballTeamId("WAS")).toBe("28");
  expect(
    normalizePlayerSearch({ query: "", season: 1920, team: "historical-P-P" })
      .team,
  ).toBe("historical-P-P");
  for (const id of [
    "pfr-../secret",
    "historical-../../../",
    "roster-xyz",
    "KC' OR 1=1",
  ])
    expect(() => footballId(id)).toThrow();
});

test("team roster uses per-team totals when published and advertises fallback scope otherwise", async () => {
  const f = fixture({ teamScoped: true });
  const p = await f.store.getTeamProfile("KC", 2025);
  expect(p?.rosterStatsScope).toBe("team");
  expect(p?.players[0].passingYards).toBe(123);
  expect(
    f.calls.some(
      ({ sql }) =>
        sql.startsWith("SELECT payload") &&
        sql.includes(".players WHERE team_id"),
    ),
  ).toBe(false);
  expect(
    f.calls.filter(({ sql }) => sql.includes("duckdb_tables()")).length,
  ).toBe(1);
  expect(
    (await fixture().store.getTeamProfile("KC", 2025))?.rosterStatsScope,
  ).toBe("season");
});
