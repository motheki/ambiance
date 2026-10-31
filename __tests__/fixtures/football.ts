// Synthetic ESPN-shaped fixtures only; not actual NFL observations or results.
export const summary = (id = "401", year = 2025) => ({
  header: {
    id,
    season: { year, type: 2 },
    week: 1,
    competitions: [
      {
        date: `${year}-09-04T00:00:00Z`,
        status: { type: { completed: true } },
        competitors: [
          {
            homeAway: "home",
            score: "24",
            team: {
              id: "21",
              displayName: "Philadelphia Eagles",
              abbreviation: "PHI",
              color: "004c54",
              logo: "https://a.espncdn.com/phi.png",
            },
          },
          {
            homeAway: "away",
            score: "20",
            team: {
              id: "6",
              displayName: "Dallas Cowboys",
              abbreviation: "DAL",
            },
          },
        ],
      },
    ],
  },
  boxscore: {
    players: [
      {
        team: { id: "21" },
        statistics: [
          {
            name: "passing",
            keys: [
              "passingYards",
              "completions/passingAttempts",
              "passingTouchdowns",
              "interceptions",
            ],
            labels: ["YDS", "C/ATT", "TD", "INT"],
            athletes: [
              {
                athlete: {
                  id: "1",
                  displayName: "Test Quarterback",
                  position: { abbreviation: "QB" },
                },
                stats: ["200", "20/30", "2", "0"],
              },
            ],
          },
          {
            name: "rushing",
            keys: ["rushingYards", "rushingTouchdowns"],
            labels: ["YDS", "TD"],
            athletes: [
              {
                athlete: {
                  id: "1",
                  displayName: "Test Quarterback",
                  position: { abbreviation: "QB" },
                },
                stats: ["40", "1"],
              },
            ],
          },
        ],
      },
    ],
    teams: [
      {
        team: { id: "21" },
        statistics: [
          {
            name: "rushingYards",
            displayValue: "40",
            value: 40,
            label: "Rushing yards",
          },
        ],
      },
    ],
  },
  drives: {
    previous: [
      {
        plays: [
          {
            id: "p1",
            text: "Test play",
            period: { number: 1 },
            clock: { displayValue: "12:00" },
            scoringPlay: false,
          },
        ],
      },
    ],
  },
});
export const page = (
  ids: string[],
  count = ids.length,
  pageIndex = 1,
  pageSize = 100,
) => ({
  count,
  pageIndex,
  pageSize,
  pageCount: Math.ceil(count / pageSize),
  items: ids.map((id) => ({
    $ref: `http://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${id}`,
  })),
});
