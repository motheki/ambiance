import type { Board, BoardPlayer } from "../../src/lib/board-types";

export const POSITIONS = ["RB", "WR", "TE", "QB", "K", "DST"] as const;
const STATUSES = [
  "No designation reported",
  "Questionable",
  "IR",
  "PUP",
  "DNR",
  "Suspended",
] as const;

/** Entirely synthetic and deterministic; no downloaded files or current clock. */
export function makePlayer(index: number): BoardPlayer {
  const pos = POSITIONS[index % POSITIONS.length];
  const skill = pos !== "K" && pos !== "DST";
  const status =
    STATUSES[Math.floor(index / POSITIONS.length) % STATUSES.length];
  const name = `Fixture Player ${index}`;
  const team = index % 2 ? "TST" : "SYN";
  return {
    id: String(index),
    gsis_id: index % 3 ? `synthetic-${index}` : null,
    name,
    pos,
    team,
    bye: index % 3 ? 5 : null,
    age: index % 3 ? 25 : null,
    rookie: index % 3 === 0,
    ecr: ((index * 17) % 241) + 1,
    ecr_tier: index % 3 ? 2 : null,
    rank_sd: 1.25,
    market_rank: index % 3 ? index + 2 : null,
    adp: index % 3 ? index + 3 : null,
    projection: skill
      ? {
          name,
          team,
          pos,
          points: 200,
          games: 17,
          targets: 80,
          receptions: 60,
          rec_yards: 700,
          rec_td: 5,
          carries: 90,
          rush_yards: 400,
          rush_td: 3,
          pass_yards: 0,
          pass_td: 0,
          interceptions: 0,
        }
      : null,
    plan_points: skill ? 190 : null,
    fp_points: skill ? 200 : null,
    history:
      index % 3
        ? {
            "2025": {
              games: 16,
              points: 180,
              ppg: 11.25,
              targets: 75,
              receptions: 55,
              carries: 80,
              rec_yards: 650,
              rush_yards: 350,
              target_share: 0.15,
              late_ppg_change: null,
              team,
            },
          }
        : {},
    weighted_ppg: index % 3 ? 11.25 : null,
    history_signal: 0.25,
    injury_history:
      index % 3
        ? [
            {
              season: 2025,
              injuries: ["Synthetic ankle report"],
              out_weeks: 1,
              report_weeks: 2,
            },
          ]
        : [],
    opportunity: index % 3 ? { games: 16, expected_ppg: 12 } : null,
    status,
    injury: status === "IR" ? "Synthetic ankle report" : null,
    injury_note: status === "IR" ? "Fixture only" : null,
    status_updated: index % 3 ? 1790726400000 : null,
    roster_status: index % 3 ? "Active" : null,
    depth: index % 3 ? 1 : null,
    coaches: {
      head_coach: "Synthetic Coach",
      coordinator: "Fixture Coordinator",
      playcaller: "Fixture Coordinator",
    },
    coach_changed: index % 2 === 0,
    team_changed: index % 2 !== 0,
    context:
      index % 11 === 0
        ? {
            min_round: 12,
            projection_invalid: false,
            status,
            injury: "Fixture only",
            note: "Reserve preference",
            date: "2026-09-30",
            url: "https://example.test/context",
          }
        : index % 19 === 0
          ? { min_round: 3 }
          : index % 17 === 0
            ? { min_round: 0 }
            : {},
    warnings: index % 2 ? ["Synthetic warning"] : [],
    news_url: index % 3 ? "https://example.test/news" : null,
    news:
      index % 3
        ? {
            url: "https://example.test/news",
            retrieved_at: "2026-09-30T00:00:00Z",
            status: "ok",
            headline: "Synthetic player report",
            article_url: "https://example.test/article",
            reported_age: "1 day ago",
          }
        : null,
    vor: skill ? 50 : null,
    score: 1000 - index,
    rank: index + 1,
    market_edge: index % 3 ? 1 : null,
  };
}

export function makeBoard(playerCount = 24): Board {
  const players = Array.from({ length: playerCount }, (_, index) =>
    makePlayer(index),
  );
  return {
    season: 2026,
    built_at: "2026-09-30T00:00:00Z",
    ranking_date: "2026-09-29",
    projection_date: "2026-09-28",
    editorial_date: "2026-09-27",
    offline: true,
    model: "synthetic-test-v1",
    league: {
      teams: 12,
      qb: 1,
      rb: 2,
      wr: 2,
      te: 1,
      flex: 1,
      bench: 6,
      kicker: 1,
      dst: 1,
      pass_td: 4,
      rounds: 15,
    },
    players,
    teams: {
      SYN: {
        head_coach: "Synthetic Coach",
        coordinator: "Fixture Coordinator",
        playcaller: "Fixture Coordinator",
      },
      TST: {},
    },
    prior_teams: { SYN: { head_coach: "Previous Coach" } },
    team_notes: {
      SYN: { note: "Synthetic team note", url: "https://example.test/team" },
    },
    baselines: {
      QB: { points: 200, player: "Fixture QB", position_rank: 13 },
      RB: { points: 150, player: "Fixture RB", position_rank: 25 },
      WR: { points: 140, player: "Fixture WR", position_rank: 37 },
      TE: { points: 100, player: "Fixture TE", position_rank: 13 },
    },
    sources: {
      synthetic: {
        url: "https://example.test/source",
        retrieved_at: "2026-09-30T00:00:00Z",
        file: "synthetic.json",
        status: "ok",
        rows: playerCount,
        seasons: [2025, "2026"],
        published_at: "2026-09-29",
        usable_rows: playerCount,
      },
      missing: {
        url: "https://example.test/missing",
        retrieved_at: "2026-09-30T00:00:00Z",
        file: "missing.json",
        status: "unavailable",
        error: "Synthetic unavailable source",
      },
    },
    warnings: ["Synthetic data: not a real player board."],
    coverage: {
      players: playerCount,
      teams: 2,
      projections: players.filter((p) => p.projection !== null).length,
      history: players.filter((p) => Object.keys(p.history).length > 0).length,
      injury_history: players.filter((p) => p.injury_history.length > 0).length,
      headlines: players.filter((p) => p.news !== null).length,
      adp: players.filter((p) => p.adp !== null).length,
      market_order: players.filter((p) => p.market_rank !== null).length,
    },
  };
}
