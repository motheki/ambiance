import { act, render, screen, within } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, expect, test, vi } from "vitest";
import { CfbLanding } from "../../src/components/cfb-landing";
import { CfbLeadersPage, leaderGroups } from "../../src/components/cfb-leaders";
import { CfbPlayerProfile, spiderAxes } from "../../src/components/cfb-player-profile";
import { CfbPlayersTable, CfbSearchResults } from "../../src/components/cfb-search";
import { CfbTeamProfile, orderRoster } from "../../src/components/cfb-team-profile";
import { CfbGameProfile, comparisonRows } from "../../src/components/cfb-game-profile";
import { CfbNoSeason } from "../../src/components/cfb-empty";
import { CfbGameLog } from "../../src/components/college/game-log";
import { ConferenceGrid } from "../../src/components/college/conference-grid";
import { PollTable } from "../../src/components/college/poll-table";
import { CfbScoreTiles, featuredOrder } from "../../src/components/college/score-tiles";
import { CfbPlayerFilters } from "../../src/components/college/player-filters";
import { CfbWeekPicker } from "../../src/components/college/week-picker";
import { modelPoll, modelSeason } from "../../convex/cfb/model";
import { cfbFixture, rankingsPage } from "../../__tests__/fixtures/cfb-season";
import type {
  CfbGameProfile as GameProfile,
  CfbLeaders,
  CfbOverview,
  CfbPlayerProfile as PlayerProfile,
  CfbScoreboard,
  CfbTeamProfile as TeamProfile,
} from "../../src/lib/cfb-types";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
const agent = createAgent();
afterEach(() => vi.clearAllMocks());

// The same documents the backend publishes, shaped as the queries return them.
const model = modelSeason(cfbFixture({ poll: modelPoll(rankingsPage) }));
const provenance = {
  season: 2025,
  seasons: [2025, 2024],
  retrievedAt: Date.UTC(2026, 0, 20, 12),
};
const overview: CfbOverview = { ...provenance, ...model.overview };
const leaders: CfbLeaders = { ...provenance, categories: model.leaders };
const scoreboard: CfbScoreboard = {
  ...provenance,
  seasonType: "regular",
  week: 1,
  weeks: model.overview.weeks ?? [],
  games: model.games.filter((game) => game.seasonType === "regular"),
};
function teamProfile(id: string): TeamProfile {
  const team = model.teams.find((t) => t.teamId === id)!;
  return {
    ...provenance,
    team,
    roster: model.players
      .filter((p) => p.teamId === id)
      .map(({ playerId, name, position, group, jersey, classYear, headshot, games, stats }) => ({
        playerId,
        name,
        position,
        group,
        jersey,
        classYear,
        headshot,
        games,
        stats,
      })),
    history: [2025, 2024].map((season) => ({
      season,
      conference: team.conference,
      subdivision: team.subdivision,
      rank: season === 2025 ? team.rank : null,
      overall: team.overall,
      conferenceRecord: team.conferenceRecord,
      pointsFor: team.pointsFor,
      pointsAgainst: team.pointsAgainst,
      games: team.games,
    })),
  };
}
function playerProfile(id: string): PlayerProfile {
  const player = model.players.find((p) => p.playerId === id)!;
  const team = model.teams.find((t) => t.teamId === player.teamId)!;
  return {
    ...provenance,
    player,
    team: {
      teamId: team.teamId,
      name: team.name,
      logo: team.logo,
      color: team.color,
      alternateColor: team.alternateColor,
      conference: team.conference,
      subdivision: team.subdivision,
    },
    career: [2025, 2024].map((season) => ({
      season,
      teamId: player.teamId,
      team: player.team,
      position: player.position,
      classYear: player.classYear,
      games: player.games,
      stats: player.stats,
    })),
  };
}
function gameProfile(id: string): GameProfile {
  const game = model.games.find((g) => g.gameId === id)!;
  const box = model.boxes.find((b) => b.gameId === id);
  return {
    season: 2025,
    retrievedAt: provenance.retrievedAt,
    game,
    box: box ? { home: box.home, away: box.away } : null,
  };
}
const row = (name: string | RegExp) => screen.getAllByRole("row", { name })[0];
/** The text of a key-stat tile (its `dt` label plus `dd` value). */
const term = (label: string) =>
  screen.getAllByText(label).find((element) => element.tagName === "DT")!.parentElement!
    .textContent;
const noteText = () => screen.getByTestId("cfb-note").textContent ?? "";

test("overview: featured games, the poll, leaders and condensed standings", () => {
  render(<CfbLanding overview={overview} scoreboard={scoreboard} leaders={leaders} />);
  expect(screen.getByRole("heading", { level: 1, name: "College football" })).toBeTruthy();
  for (const name of ["Latest results", "AP Top 25", "Leaders", "Standings"])
    expect(screen.getByRole("heading", { level: 2, name })).toBeTruthy();
  // The header tabs replace the old section chips.
  expect(screen.queryByRole("link", { name: "Rankings & conferences" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Stat leaders" })).toBeNull();
  // Score tiles link to the game and announce both scores.
  expect(screen.getByRole("link", { name: "Final: Beta 10, Alpha 30" }).getAttribute("href")).toBe(
    "/college/games/1001",
  );
  expect(screen.getByRole("link", { name: /All 9 games/ }).getAttribute("href")).toBe(
    "/college/games?season=2025&week=1",
  );
  // Poll rows: rank, team, record, points; unknown votes are a dash, not zero.
  const poll = within(screen.getByRole("table", { name: /AP Top 25/ }));
  const first = within(poll.getAllByRole("row")[1]);
  expect(first.getByRole("link", { name: /Alpha/ }).getAttribute("href")).toBe(
    "/college/teams/1?season=2025",
  );
  expect(first.getByText("5-0")).toBeTruthy();
  expect(first.getByText("1,500")).toBeTruthy();
  expect(within(poll.getAllByRole("row")[2]).getByText("NR")).toBeTruthy();
  // Standings are condensed to each conference's leaders with a link to the rest.
  expect(screen.getByRole("table", { name: "Big Test standings" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "All teams" }).getAttribute("href")).toBe(
    "/college/teams?season=2025",
  );
  // Caveats stay; sources and refresh times live on /sources only.
  expect(noteText()).toMatch(/Box scores cover/);
  expect(document.body.textContent).not.toMatch(/ESPN|cfbfastR|Retrieved|2026-01-20/);
});

test("on a phone the poll keeps four columns; votes and movement join from sm", () => {
  render(<PollTable poll={overview.poll!} season={2025} />);
  const headers = screen.getAllByRole("columnheader");
  expect(headers.map((h) => h.textContent)).toEqual(["#", "Team", "W-L", "PTS", "1ST", "+/−"]);
  expect(headers.slice(0, 4).every((h) => !h.className.includes("hidden"))).toBe(true);
  for (const header of headers.slice(4))
    expect(header.className).toMatch(/(?=.*\bhidden\b)(?=.*\bsm:table-cell\b)/);
});

test("an overview without a poll or games says so in one line", () => {
  render(<CfbLanding overview={{ ...overview, poll: null }} scoreboard={null} leaders={null} />);
  expect(screen.getByText("No AP poll published for 2025")).toBeTruthy();
  expect(screen.getByText("No games this week")).toBeTruthy();
});

test("a failed section reads as unavailable, never as an empty week or season", () => {
  render(
    <CfbLanding
      overview={overview}
      scoreboard={null}
      leaders={null}
      unavailable={{ scoreboard: true, leaders: true }}
    />,
  );
  expect(screen.getByText("Games are unavailable right now")).toBeTruthy();
  expect(screen.getByText("Leaders are unavailable right now")).toBeTruthy();
  expect(screen.queryByText("No games this week")).toBeNull();
  expect(screen.queryByText("No statistics recorded yet")).toBeNull();
});

test("featured order puts ranked games first, then kickoff", () => {
  const tiles = featuredOrder(scoreboard.games).map((game) => game.gameId);
  expect(tiles.indexOf("1001")).toBeLessThan(tiles.indexOf("1005"));
  render(<CfbScoreTiles games={scoreboard.games.slice(0, 1)} detail="status" />);
  expect(screen.getByText("Final")).toBeTruthy();
});

test("standings cards condense with a link to the full conference", () => {
  render(
    <ConferenceGrid
      conferences={overview.fbs}
      season={2025}
      compact
      limit={1}
      moreHref="/college/teams?season=2025"
    />,
  );
  const more = screen.getByRole("link", { name: "2 more" });
  expect(screen.getAllByRole("table", { name: "Big Test standings" })[0]).toBeTruthy();
  expect(more.getAttribute("href")).toBe("/college/teams?season=2025#conf-big-test");
  // Compact cards show records only.
  expect(screen.queryByRole("columnheader", { name: "DIFF" })).toBeNull();
});

test("leaders: category tabs over ranked boards, minimums behind an info button", () => {
  render(<CfbLeadersPage leaders={leaders} />);
  expect(screen.getByRole("heading", { level: 1, name: "Leaders" })).toBeTruthy();
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Passing",
    "Rushing",
    "Receiving",
    "Defense",
    "Special teams",
  ]);
  const board = within(screen.getByRole("region", { name: "Passing yards leaders" }));
  const first = board.getAllByRole("link")[0];
  expect(first.getAttribute("href")).toBe("/college/players/101?season=2025");
  expect(first.textContent).toContain("Ann Passer");
  expect(first.textContent).toContain("Alpha · QB");
  expect(first.textContent).toContain("400");
  expect(screen.getByRole("button", { name: "Passer rating qualification" })).toBeTruthy();
});

test("leader groups keep known categories and collect the rest", () => {
  const groups = leaderGroups([
    ...model.leaders,
    { key: "new", label: "New", format: "int", minimum: null, rows: [] },
  ]);
  expect(groups.at(-1)).toMatchObject({ id: "other" });
  expect(groups[0].categories.map((c) => c.key)).toEqual(["passYds", "passTd", "rating"]);
});

test("team profile: identity, season strip, results, statistics, roster and history", async () => {
  render(<CfbTeamProfile profile={teamProfile("1")} />);
  expect(screen.getByRole("heading", { level: 1, name: "Alpha" })).toBeTruthy();
  const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
  expect(crumbs.getByRole("link", { name: "Teams" }).getAttribute("href")).toBe(
    "/college/teams?season=2025",
  );
  expect(screen.getByText("Aces")).toBeTruthy();
  expect(term("Record")).toContain("5-0");
  expect(term("Big Test")).toContain("2-0");
  expect(term("Neutral")).toContain("2-0");
  expect(term("AP rank")).toContain("#1");
  // No caveat sentences under titles: they are behind info buttons.
  expect(screen.queryByText(/Conference record excludes championship games/)).toBeNull();
  expect(screen.getByRole("button", { name: "About the record" })).toBeTruthy();
  // Results: the bowl is marked POST and links to the game; opponents link.
  const results = within(screen.getByRole("region", { name: "Results" }));
  const bowl = results.getByRole("link", { name: "Win 31–28, game details" });
  expect(bowl.getAttribute("href")).toBe("/college/games/1008");
  expect(results.getAllByTitle("Postseason").length).toBe(1);
  expect(results.getAllByRole("link", { name: /Delta/ })[0].getAttribute("href")).toBe(
    "/college/teams/4?season=2025",
  );
  // Team statistics from the team box score.
  const stats = within(screen.getByRole("table", { name: "Offense, 2025 totals" }));
  expect(stats.getByText("450")).toBeTruthy();
  expect(stats.getByText("50.0%")).toBeTruthy();
  expect(
    within(
      screen.getByRole("table", {
        name: "Offense, 2025 per game",
        hidden: true,
      }),
    ).getByText("450.0"),
  ).toBeTruthy();
  // Roster: one table per group, a filter, and dashes (not zeros) for a lineman.
  const passer = row(/Ann Passer/);
  expect(
    within(passer)
      .getByRole("link", { name: /Ann Passer/ })
      .getAttribute("href"),
  ).toBe("/college/players/101?season=2025");
  expect(passer.textContent).toContain("400");
  const lineman = row(/Lyle Lineman/);
  expect(lineman.textContent).not.toMatch(/\b0\b/);
  expect(screen.getByRole("radiogroup", { name: "Position group" })).toBeTruthy();
  await act(async () => {
    const result = await agent.act({
      steps: [{ ref: "Position group", action: "setValue", args: ["K"] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });
  expect(screen.queryByRole("region", { name: "Alpha Quarterback" })).toBeNull();
  expect(screen.getByRole("region", { name: "Alpha Kicker" })).toBeTruthy();
  // History links each imported season.
  expect(screen.getByRole("link", { name: "2024" }).getAttribute("href")).toBe(
    "/college/teams/1?season=2024",
  );
  expect(screen.getAllByRole("link", { name: "Overview" })[0].getAttribute("href")).toBe(
    "#overview",
  );
});

test("roster order follows position groups, then games played", () => {
  const names = orderRoster(teamProfile("1").roster).map((p) => p.name);
  expect(names.indexOf("Ann Passer")).toBeLessThan(names.indexOf("Bob Runner"));
  expect(names.indexOf("Bob Runner")).toBeLessThan(names.indexOf("Cy Catcher"));
  expect(names.indexOf("Cy Catcher")).toBeLessThan(names.indexOf("Lyle Lineman"));
  expect(names.indexOf("Lyle Lineman")).toBeLessThan(names.indexOf("Dee Fender"));
});

test("an FCS team has no roster or team statistics, said in one line each", () => {
  render(<CfbTeamProfile profile={teamProfile("5")} />);
  expect(screen.getByRole("heading", { level: 1, name: "Echo" })).toBeTruthy();
  expect(screen.getByText("Rosters cover FBS programs")).toBeTruthy();
  expect(screen.getByText("No team box scores recorded")).toBeTruthy();
  // An unlinked lower-division opponent is text, not a broken link.
  const results = within(screen.getByRole("region", { name: "Results" }));
  expect(results.queryByRole("link", { name: /Division Two U/ })).toBeNull();
  expect(results.getByText("Division Two U")).toBeTruthy();
});

test("player profile: key stats, percentiles, statistics switch and career", () => {
  render(<CfbPlayerProfile profile={playerProfile("101")} />);
  expect(screen.getByRole("heading", { level: 1, name: "Ann Passer" })).toBeTruthy();
  expect(screen.getByText(/6′ 2″ · 210 lb/)).toBeTruthy();
  expect(screen.getByText(/Springfield, IL/)).toBeTruthy();
  expect(term("Pass yds")).toContain("400");
  expect(term("Cmp %")).toContain("60.0%");
  // Percentile table: each column is named, values carry their unit, ranks
  // read as ordinals, and the inversion note shows on hover.
  const meters = within(
    screen.getByRole("table", {
      name: "Percentile rank among FBS quarterbacks, 2025",
    }),
  );
  expect(meters.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
    "Statistic",
    "Value",
    "Percentile",
  ]);
  const yards = within(meters.getByRole("row", { name: /^Passing yds\/game/ }));
  expect(yards.getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
    "200.0yds/g",
    "46th",
  ]);
  // A percentage is its own unit: nothing is appended to it.
  const completion = within(meters.getByRole("row", { name: /^Completion percentage/ }));
  expect(completion.getAllByRole("cell")[0].textContent).toBe("60.0%");
  expect(meters.getByTitle(/Interception rate: Lower is better/)).toBeTruthy();
  // Season statistics name each category; unrecorded ones are absent, not zeros.
  expect(screen.getByRole("table", { name: "Passing, 2025 season" })).toBeTruthy();
  expect(screen.queryByRole("table", { name: "Receiving, 2025 season" })).toBeNull();
  expect(screen.getByRole("radio", { name: "Career" })).toBeTruthy();
  // Career: newest season first, then the summed career row.
  const career = within(screen.getByRole("table", { name: "Career by season" }))
    .getAllByRole("row")
    .map((r) => r.textContent ?? "");
  expect(career.slice(2).map((text) => text.slice(0, 4))).toEqual(["2025", "2024", "Care"]);
  expect(career.at(-1)).toContain("800");
  expect(noteText()).toMatch(/Percentiles compare FBS players/);
  expect(document.body.textContent).not.toMatch(/ESPN|cfbfastR|Retrieved|imported/);
});

test("unranked axes keep their value and say why; unknown axes are dashes", () => {
  const sparse = spiderAxes(model.players.find((p) => p.playerId === "299")!.spider);
  const completion = sparse.find((axis) => axis.key === "cmpPct")!;
  expect(completion).toMatchObject({ display: "33.3%", percentile: null });
  expect(completion.unit).toBeUndefined();
  expect(completion.note).toMatch(/Minimum 5 pass attempts/);
  expect(sparse.find((axis) => axis.key === "rushYdsG")).toMatchObject({
    display: "—",
    percentile: null,
    note: "Not recorded",
  });
  // A dash has nothing to measure, so it takes no unit.
  expect(sparse.find((axis) => axis.key === "rushYdsG")!.unit).toBeUndefined();
});

test("a lineman has no percentile profile or statistics, stated plainly", () => {
  render(<CfbPlayerProfile profile={playerProfile("106")} />);
  expect(screen.getByText("Box scores record no statistics for offensive linemen")).toBeTruthy();
  expect(screen.getByText("No statistics recorded in 2025")).toBeTruthy();
  expect(screen.getByText("No career statistics recorded")).toBeTruthy();
});

test("the game log marks DNP only when the box score exists without the player's line", () => {
  const player = model.players.find((p) => p.playerId === "101")!;
  const schedule = model.teams.find((t) => t.teamId === "1")!.schedule.filter((g) => g.completed);
  render(
    <CfbGameLog
      entries={schedule.map((game, index) => ({
        game,
        stats: index === 0 ? player.stats : null,
        // The third game's box score is unpublished: unknown, not DNP.
        boxScore: index !== 2,
      }))}
      season={2025}
      group="QB"
      name="Ann Passer"
    />,
  );
  const rows = within(screen.getByRole("table", { name: "Ann Passer 2025 game log" }))
    .getAllByRole("row")
    .slice(2);
  expect(rows.length).toBe(schedule.length);
  expect(rows[0].textContent).toContain("400");
  expect(within(rows[1]).getByTitle("Did not play")).toBeTruthy();
  if (rows[2]) {
    expect(within(rows[2]).queryByTitle("Did not play")).toBeNull();
    expect(within(rows[2]).getByTitle("Box score unavailable")).toBeTruthy();
  }
  expect(screen.getByText(/2025 · 1 played/)).toBeTruthy();
});

test("game profile: score header, team comparison and box score by unit", () => {
  render(<CfbGameProfile profile={gameProfile("1001")} />);
  expect(screen.getByRole("heading", { level: 1, name: "Beta at Alpha" })).toBeTruthy();
  const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
  expect(crumbs.getByRole("link", { name: "Games" }).getAttribute("href")).toBe(
    "/college/games?season=2025",
  );
  expect(screen.getByLabelText("Beta 10, Alpha 30")).toBeTruthy();
  const comparison = within(screen.getAllByRole("table", { name: "Team comparison" })[0]);
  expect(comparison.getByText("450")).toBeTruthy();
  expect(screen.getByText("6/12 · 50.0%")).toBeTruthy();
  // Both teams' box scores are in the page; the switch shows one at a time.
  expect(screen.getByText("No player statistics recorded for Beta")).toBeTruthy();
  expect(screen.getByRole("region", { name: "Alpha Offense", hidden: true })).toBeTruthy();
  expect(screen.getByRole("radiogroup", { name: "Team" })).toBeTruthy();
});

test("a game without a box score says so instead of empty tables", () => {
  render(<CfbGameProfile profile={gameProfile("1009")} />);
  expect(screen.getByText("Team stats appear after kickoff")).toBeTruthy();
  expect(screen.getByText("Box score after kickoff")).toBeTruthy();
});

test("comparison rows keep missing sides as dashes and drop empty rows", () => {
  const rows = comparisonRows(model.boxes[0].home.totals, null);
  expect(rows.find((r) => r.label === "Third down")).toMatchObject({
    away: 50,
    home: null,
  });
  expect(rows.find((r) => r.label === "Possession")).toBeUndefined();
});

test("players table: production rank, the group's stat line and page links", () => {
  const players = model.players
    .filter((p) => p.group === "QB")
    .slice(0, 3)
    .map(
      ({ playerId, name, teamId, team, position, group, classYear, headshot, games, stats }) => ({
        playerId,
        name,
        teamId,
        team,
        position,
        group,
        classYear,
        headshot,
        games,
        production: 0,
        stats,
      }),
    );
  render(
    <CfbPlayersTable
      players={players}
      season={2025}
      group="QB"
      page={2}
      hasMore
      teams={new Map([["1", { abbreviation: "ALP", logo: null }]])}
      params={{ group: "QB", team: "" }}
    />,
  );
  expect(screen.getByRole("heading", { level: 2, name: "Quarterbacks" })).toBeTruthy();
  const table = within(screen.getByRole("table", { name: "College quarterbacks, 2025" }));
  expect(table.getByRole("columnheader", { name: "RTG" })).toBeTruthy();
  expect(table.getAllByRole("row")[2].textContent).toMatch(/^26/);
  expect(screen.getByRole("link", { name: "Next page" }).getAttribute("href")).toBe(
    "/college/players?season=2025&group=QB&page=3",
  );
  expect(screen.getByRole("link", { name: "Previous page" }).getAttribute("href")).toBe(
    "/college/players?season=2025&group=QB",
  );
});

test("filters navigate and keep the season", async () => {
  render(
    <CfbPlayerFilters
      season={2025}
      seasons={[2025, 2024]}
      group=""
      team=""
      groups={[{ value: "QB", label: "QB" }]}
      teams={[{ value: "1", label: "Alpha" }]}
    />,
  );
  await act(async () => {
    const result = await agent.act({
      steps: [{ ref: "Position group", action: "setValue", args: ["QB"] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });
  expect(push).toHaveBeenCalledWith("/college/players?season=2025&group=QB", {
    transitionTypes: ["nav-lateral"],
    scroll: false,
  });
});

test("the week picker steps weeks and switches subdivision in the URL", async () => {
  render(
    <CfbWeekPicker
      season={2025}
      division="fbs"
      selected="1"
      weeks={[
        { value: "1", label: "Week 1" },
        { value: "post-1", label: "Postseason" },
      ]}
    />,
  );
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Previous week" }).disabled).toBe(
    true,
  );
  await act(async () => {
    const result = await agent.act({
      steps: [{ ref: "Next week", action: "press" }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });
  expect(push).toHaveBeenLastCalledWith("/college/games?season=2025&week=post-1", {
    transitionTypes: ["nav-lateral"],
    scroll: false,
  });
  await act(async () => {
    const result = await agent.act({
      steps: [{ ref: "Subdivision", action: "setValue", args: ["fcs"] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });
  expect(push).toHaveBeenLastCalledWith("/college/games?season=2025&week=1&division=fcs", {
    transitionTypes: ["nav-lateral"],
    scroll: false,
  });
});

test("search lists matching teams and players, and asks for two letters first", () => {
  const result = {
    ...provenance,
    teams: [
      {
        teamId: "1",
        name: "Alpha",
        logo: null,
        conference: "Big Test",
        subdivision: "fbs" as const,
      },
    ],
    players: [
      {
        playerId: "101",
        name: "Ann Passer",
        teamId: "1",
        team: "Alpha",
        position: "QB",
        headshot: null,
      },
    ],
  };
  const { unmount } = render(<CfbSearchResults result={result} query="a" />);
  expect(screen.getByText("Type at least two letters of a name")).toBeTruthy();
  unmount();
  render(<CfbSearchResults result={result} query="al" />);
  expect(screen.getByRole("link", { name: /Ann Passer/ }).getAttribute("href")).toBe(
    "/college/players/101?season=2025",
  );
  expect(screen.getByRole("link", { name: /Alpha/ }).getAttribute("href")).toBe(
    "/college/teams/1?season=2025",
  );
  expect(screen.getByRole("link", { name: "Clear search “al”" }).getAttribute("href")).toBe(
    "/college/players?season=2025",
  );
});

test("a season that was never imported offers the imported ones", () => {
  render(
    <CfbNoSeason
      title="College football"
      pathname="/college"
      seasons={[2025, 2024]}
      requested={2019}
    />,
  );
  expect(screen.getByText("No 2019 season data")).toBeTruthy();
  expect(screen.getByText("Choose one of the available seasons.")).toBeTruthy();
});
