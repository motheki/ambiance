import { render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { CfbLanding } from "../../src/components/cfb-landing";
import { CfbLeadersPage } from "../../src/components/cfb-leaders";
import { CfbPlayerProfile, spiderAxes } from "../../src/components/cfb-player-profile";
import { CfbSearchResults } from "../../src/components/cfb-search";
import { CfbTeamProfile, orderRoster } from "../../src/components/cfb-team-profile";
import { CfbNoSeason } from "../../src/components/cfb-empty";
import { modelPoll, modelSeason } from "../../convex/cfb/model";
import { cfbFixture, rankingsPage } from "../../__tests__/fixtures/cfb-season";
import type {
  CfbLeaders,
  CfbOverview,
  CfbPlayerProfile as PlayerProfile,
  CfbTeamProfile as TeamProfile,
} from "../../src/lib/cfb-types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));

// The same documents the backend publishes, shaped as the queries return them.
const model = modelSeason(cfbFixture({ poll: modelPoll(rankingsPage) }));
const provenance = {
  season: 2025,
  seasons: [2025, 2024],
  retrievedAt: Date.UTC(2026, 0, 20, 12),
};
const overview: CfbOverview = { ...provenance, ...model.overview };
const leaders: CfbLeaders = { ...provenance, categories: model.leaders };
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
const row = (name: string | RegExp) => screen.getAllByRole("row", { name })[0];
/** The text of a metric tile (its `dt` label plus `dd` value). */
const term = (label: string) =>
  screen.getAllByText(label).find((element) => element.tagName === "DT")!.parentElement!
    .textContent;
const provenanceText = () => screen.getByTestId("cfb-provenance").textContent ?? "";

test("landing: AP Top 25, then conferences with FBS separated from FCS", () => {
  render(<CfbLanding overview={overview} />);
  expect(screen.getByRole("heading", { level: 1, name: "College football." })).toBeTruthy();
  const poll = screen.getByRole("heading", { level: 2, name: "AP Top 25" });
  const fbs = screen.getByRole("heading", {
    level: 2,
    name: "FBS conferences",
  });
  const fcs = screen.getByRole("heading", {
    level: 2,
    name: "FCS conferences",
  });
  expect(poll.compareDocumentPosition(fbs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(fbs.compareDocumentPosition(fcs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // Rank, team, published record; unknown vote totals are a dash, not zero.
  const first = within(row(/^1 .*Alpha/));
  expect(first.getByRole("link", { name: /Alpha/ }).getAttribute("href")).toBe(
    "/college/teams/1?season=2025",
  );
  expect(first.getByText("5-0")).toBeTruthy();
  expect(first.getByText("1,500")).toBeTruthy();
  const second = within(row(/^2 .*Beta/));
  expect(second.getAllByText("—").length).toBe(2);
  expect(second.getByText("NR")).toBeTruthy();
  // Standings order and records inside a conference card.
  const card = screen
    .getByRole("heading", { level: 3, name: "Big Test" })
    .closest("[data-slot=card]")!;
  const teams = within(card as HTMLElement)
    .getAllByRole("row")
    .slice(1)
    .map((r) => r.textContent);
  expect(teams[0]).toContain("Alpha");
  expect(teams[0]).toContain("2-0");
  expect(teams[0]).toContain("5-0");
  expect(teams[1]).toContain("Beta");
  expect(teams[2]).toContain("Gamma");
  expect(screen.getByRole("heading", { level: 3, name: "Small Conf" })).toBeTruthy();
  // A team without a completed game shows an unknown record.
  expect(within(row(/Foxtrot/)).getAllByText("—").length).toBe(2);
  expect(screen.getByRole("link", { name: "Stat leaders" }).getAttribute("href")).toBe(
    "/college/leaders?season=2025",
  );
  expect(screen.getByRole("search")).toBeTruthy();
  expect(provenanceText()).toMatch(/sportsdataverse/);
  expect(provenanceText()).toMatch(/ESPN/);
  expect(provenanceText()).toMatch(/cfbfastR/);
  expect(provenanceText()).toMatch(/Retrieved 2026-01-20 12:00 UTC/);
  expect(provenanceText()).toMatch(/4 of 7 completed FBS games/);
});

test("landing without a poll says so instead of showing an empty table", () => {
  render(<CfbLanding overview={{ ...overview, poll: null }} />);
  expect(screen.getByText("AP poll unavailable")).toBeTruthy();
});

test("leaders: one ranked table per category with links and qualifying minimums", () => {
  render(<CfbLeadersPage leaders={leaders} />);
  const card = screen
    .getByRole("heading", { level: 2, name: "Passing yards" })
    .closest("[data-slot=card]")!;
  const rows = within(card as HTMLElement).getAllByRole("row");
  expect(rows[1].textContent).toContain("Ann Passer");
  expect(rows[1].textContent).toContain("400");
  expect(within(rows[1]).getByRole("link", { name: "Ann Passer" }).getAttribute("href")).toBe(
    "/college/players/101?season=2025",
  );
  expect(within(rows[1]).getByRole("link", { name: "Alpha" }).getAttribute("href")).toBe(
    "/college/teams/1?season=2025",
  );
  expect(screen.getByText(/Minimum 14 pass attempts per team game/)).toBeTruthy();
  expect(provenanceText()).toMatch(/Retrieved/);
});

test("team profile: identity, record, schedule, leaders, roster and history", () => {
  render(<CfbTeamProfile profile={teamProfile("1")} />);
  expect(screen.getByRole("heading", { level: 1, name: "Alpha" })).toBeTruthy();
  expect(screen.getByText("Aces")).toBeTruthy();
  expect(screen.getAllByText("Big Test").length).toBeGreaterThan(0);
  expect(term("Overall record")).toContain("5-0");
  expect(term("Conference record")).toContain("2-0");
  expect(term("Neutral site")).toContain("2-0");
  expect(term("Points for")).toContain("147");
  expect(term("AP rank")).toContain("#1");
  expect(term("Total yards per game")).toContain("450");
  // Schedule: result, conference flag, postseason label, links to opponents.
  const bowl = within(row(/Test Bowl/));
  expect(bowl.getByText("W 31–28")).toBeTruthy();
  expect(bowl.getByText("Postseason")).toBeTruthy();
  expect(bowl.getByRole("link", { name: /Delta/ }).getAttribute("href")).toBe(
    "/college/teams/4?season=2025",
  );
  expect(within(row(/Sep 6, 2025/)).getByText("Conference")).toBeTruthy();
  expect(within(row(/Big Test Championship/)).queryByText("Conference")).toBeNull();
  // Leaders and roster.
  expect(screen.getByRole("heading", { level: 3, name: "Rushing yards" })).toBeTruthy();
  const passer = within(row(/Ann Passer.*QB/));
  expect(passer.getByRole("link", { name: /Ann Passer/ }).getAttribute("href")).toBe(
    "/college/players/101?season=2025",
  );
  expect(passer.getByText("400")).toBeTruthy();
  // A roster-only player has no games and no production: dashes, not zeros.
  const lineman = row(/Lyle Lineman/);
  expect(lineman.textContent).not.toMatch(/\b0\b/);
  expect(within(lineman).getAllByText("—").length).toBe(2);
  // History links each imported season.
  expect(screen.getByRole("link", { name: "2024" }).getAttribute("href")).toBe(
    "/college/teams/1?season=2024",
  );
  expect(provenanceText()).toMatch(/Player box scores cover 2 of 5 completed games/);
});

test("roster order follows position groups, then games played", () => {
  const names = orderRoster(teamProfile("1").roster).map((p) => p.name);
  expect(names.indexOf("Ann Passer")).toBeLessThan(names.indexOf("Bob Runner"));
  expect(names.indexOf("Bob Runner")).toBeLessThan(names.indexOf("Cy Catcher"));
  expect(names.indexOf("Cy Catcher")).toBeLessThan(names.indexOf("Lyle Lineman"));
  expect(names.indexOf("Lyle Lineman")).toBeLessThan(names.indexOf("Dee Fender"));
});

test("an FCS team explains that rosters and player statistics are FBS-only", () => {
  render(<CfbTeamProfile profile={teamProfile("5")} />);
  expect(screen.getByRole("heading", { level: 1, name: "Echo" })).toBeTruthy();
  expect(screen.getByText("Roster unavailable")).toBeTruthy();
  expect(screen.getAllByText(/imported for FBS programs only/).length).toBe(2);
  expect(screen.getByText("Team statistics unavailable")).toBeTruthy();
  // An unlinked lower-division opponent is text, not a broken link.
  expect(within(row(/Division Two U/)).queryByRole("link")).toBeNull();
});

test("player profile: biography, percentile table, season and career statistics", () => {
  render(<CfbPlayerProfile profile={playerProfile("101")} />);
  expect(screen.getByRole("heading", { level: 1, name: "Ann Passer" })).toBeTruthy();
  expect(screen.getByText("6′ 2″")).toBeTruthy();
  expect(screen.getByText("210 lb")).toBeTruthy();
  expect(screen.getByText("Springfield, IL")).toBeTruthy();
  // The spider's accessible table: value, percentile, and the inversion note.
  expect(screen.getByText(/Percentile rank among FBS quarterbacks, 2025/)).toBeTruthy();
  const yards = within(row(/Passing yards per game/));
  expect(yards.getByText("200.0")).toBeTruthy();
  expect(yards.getByText("46")).toBeTruthy();
  expect(row(/Interception rate/).textContent).toMatch(/Lower is better/);
  // Season statistics by category; absent categories are not rendered as zeros.
  expect(screen.getByRole("heading", { level: 3, name: "Passing" })).toBeTruthy();
  expect(term("Completion percentage")).toContain("60.0%");
  expect(screen.queryByRole("heading", { level: 3, name: "Receiving" })).toBeNull();
  // Career tables, one row per season, oldest first.
  const career = within(screen.getByRole("region", { name: "Passing by season" })).getAllByRole(
    "row",
  );
  expect(career.map((r) => r.textContent!.slice(0, 4))).toEqual(["Seas", "2024", "2025"]);
  expect(career[2].textContent).toContain("400");
  expect(provenanceText()).toMatch(/same position group and season/);
});

test("unranked axes keep their value and say why; unknown axes are dashes", () => {
  const sparse = spiderAxes(model.players.find((p) => p.playerId === "299")!.spider);
  const completion = sparse.find((axis) => axis.key === "cmpPct")!;
  expect(completion).toMatchObject({ display: "33.3%", percentile: null });
  expect(completion.note).toMatch(/Minimum 5 pass attempts/);
  expect(sparse.find((axis) => axis.key === "rushYdsG")).toMatchObject({
    display: "—",
    percentile: null,
    note: "Not recorded",
  });
});

test("a lineman has no percentile profile or statistics, stated plainly", () => {
  render(<CfbPlayerProfile profile={playerProfile("106")} />);
  expect(screen.getByText("No percentile profile")).toBeTruthy();
  expect(screen.getByText(/no statistics for offensive linemen/)).toBeTruthy();
  expect(screen.getByText("No season statistics")).toBeTruthy();
  expect(screen.getByText("No career statistics")).toBeTruthy();
  // Unknown height and weight are dashes.
  expect(term("Height")).toContain("—");
});

test("search lists matching teams and players, and prompts before a query", () => {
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
  expect(screen.getByText("Search by name")).toBeTruthy();
  unmount();
  render(<CfbSearchResults result={result} query="al" />);
  expect(screen.getByRole("link", { name: /Ann Passer/ }).getAttribute("href")).toBe(
    "/college/players/101?season=2025",
  );
  expect(screen.getByRole("link", { name: /Alpha/ }).getAttribute("href")).toBe(
    "/college/teams/1?season=2025",
  );
  // The search field suggests as you type (an ARIA combobox) and keeps the query.
  const field = screen.getByRole("combobox", { name: "Find a college player or team" });
  expect((field as HTMLInputElement).value).toBe("al");
  expect(field.closest("form")?.getAttribute("action")).toBe("/college/players");
});

test("a season that was never imported offers the imported ones", () => {
  render(
    <CfbNoSeason
      title="College football."
      pathname="/college"
      seasons={[2025, 2024]}
      requested={2019}
    />,
  );
  expect(screen.getByText("No 2019 season data")).toBeTruthy();
  expect(screen.getByText("Choose one of the imported seasons.")).toBeTruthy();
});
