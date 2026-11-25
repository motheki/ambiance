import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, expect, test, vi } from "vitest";
import { NflExplorer } from "../../src/components/nfl-explorer";
import { NflQuestion } from "../../src/components/nfl-question";
import { NflTeams } from "../../src/components/nfl-teams";
import { NflGames } from "../../src/components/nfl-games";
import { NflTrends } from "../../src/components/nfl-trends";
import { GameComparison } from "../../src/components/nfl-game-comparison";
import { games, home, away, player, gameProfile } from "../../__tests__/fixtures/ui/football";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
const agent = createAgent();
const initial = { players: [player], total: 30, hasMore: true };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function names(expected: string[]) {
  const snapshot = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more");
  for (const entry of snapshot) expect(entry.label, `${entry.component} is unnamed`).toBeTruthy();
  for (const label of expected) expect(snapshot.map((entry) => entry.label)).toContain(label);
  return snapshot;
}
async function change(ref: string, action: string, args: unknown[] = []) {
  await act(async () => {
    const result = await agent.act({ steps: [{ ref, action, args }] });
    expect(result.ok, result.error?.message).toBe(true);
  });
}

test("agents can search, choose filters, page results and navigate seasons", async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify(initial), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  render(
    <NflExplorer initial={initial} season={2026} seasons={[2026, 2025]} teams={[home, away]} />,
  );
  names(["Search players", "Position", "Team", "Season", "Previous", "Next"]);
  await change("Next", "press");
  await waitFor(() =>
    expect(fetcher).toHaveBeenLastCalledWith(
      expect.stringContaining("offset=25"),
      expect.anything(),
    ),
  );
  await screen.findByText("26–26 of 30 players");
  await change("Previous", "press");
  await screen.findByText("1–1 of 30 players");
  await change("Search players", "setValue", ["Quarterback"]);
  const choices = await agent.query({ within: "Position" });
  expect(Array.isArray(choices)).toBe(true);
  const qb =
    Array.isArray(choices) &&
    choices.flatMap((entry) => entry.items ?? []).find((entry) => entry.label === "QB");
  expect(qb).toBeTruthy();
  await change("Position", "setValue", [qb && qb.label]);
  await change("Team", "setValue", [home.name]);
  await waitFor(() =>
    expect(fetcher).toHaveBeenLastCalledWith(
      expect.stringContaining("position=QB&team=991"),
      expect.anything(),
    ),
  );
  expect(screen.getByLabelText<HTMLInputElement>("Search players").value).toBe("Quarterback");
  await change("Season", "setValue", ["2025"]);
  expect(push).toHaveBeenCalledWith("/nfl/players?season=2025", expect.anything());
});

test("agents can ask questions and explore any statistic from the leaders page", async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify(initial), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  render(<NflQuestion season={2026} />);
  names(["Your football question", "Explore a statistic", "Ask"]);
  await change("Your football question", "setValue", ["Passing yards leaders"]);
  await change("Ask", "press");
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining("question=Passing+yards+leaders"),
      expect.anything(),
    ),
  );
  await screen.findByText("Answer unavailable");
  const statistics = await agent.query({
    within: "Explore a statistic",
    text: "Rushing yards after contact",
  });
  expect(
    Array.isArray(statistics) &&
      statistics.some((entry) =>
        entry.items?.some((item) => item.label === "Rushing yards after contact"),
      ),
  ).toBe(true);
  await change("Explore a statistic", "setValue", ["Passing yards"]);
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining("question=Passing+yards+leaders+in+2026"),
      expect.anything(),
    ),
  );
});

test("team search updates visible results through the agent", async () => {
  render(<NflTeams teams={[home, away]} season={2026} />);
  names(["Find a team"]);
  await change("Find a team", "setValue", ["Home"]);
  expect(screen.queryByText(away.name)).toBeNull();
  expect(screen.getByText(home.name)).toBeTruthy();
});

test("keyboard selection closes the list and restores focus; game view updates via the agent", async () => {
  render(
    <NflGames
      games={[...games, { ...games[0], id: "future", completed: false, date: "2027-01-01" }]}
      teams={[home, away]}
      asOfDate="2026-10-01"
    />,
  );
  names(["Games view", "Week", "Team"]);
  const user = userEvent.setup();
  const team = screen.getByRole("combobox", { name: "Team" });
  team.focus();
  await user.keyboard("{Enter}{ArrowDown}{Enter}");
  expect(document.activeElement).toBe(team);
  expect(team.textContent).toContain(away.name);
  await change("Week", "setValue", ["All weeks"]);
  await change("Team", "setValue", ["All teams"]);
  await change("Games view", "setValue", [["schedule"]]);
  expect(screen.getByRole("button", { name: "Schedule" }).getAttribute("aria-pressed")).toBe(
    "true",
  );
  expect(screen.getByRole("region", { name: "Upcoming games" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Scores" }));
  await user.keyboard("{ArrowRight} ");
  expect(screen.getByRole("button", { name: "Schedule" }).getAttribute("aria-pressed")).toBe(
    "true",
  );
});

test("trend controls update the accessible chart data", async () => {
  render(
    <NflTrends
      title="Career"
      description="Season totals"
      series={[
        {
          key: "yards",
          label: "Passing yards",
          points: [{ label: "2026", value: 300 }],
        },
        {
          key: "tds",
          label: "Touchdowns",
          points: [{ label: "2026", value: 5 }],
        },
      ]}
    />,
  );
  names(["Career metric"]);
  await change("Career metric", "setValue", ["Touchdowns"]);
  expect(screen.getByText("Career · Touchdowns")).toBeTruthy();
  expect(screen.getByText("5")).toBeTruthy();
});

test("game comparison offers named metric choices to agents", async () => {
  render(<GameComparison profile={gameProfile} />);
  const snapshot = names(["Team statistic"]);
  const control = snapshot.find((entry) => entry.label === "Team statistic")!;
  expect(control.actions.length).toBeGreaterThan(0);
  const choices = await agent.query({ within: "Team statistic" });
  const choice = Array.isArray(choices) ? choices[0]?.items?.[1] : undefined;
  expect(choice).toBeTruthy();
  await change("Team statistic", "setValue", [choice!.label]);
  expect(screen.getByRole("combobox", { name: "Team statistic" }).textContent).toContain(
    choice!.label,
  );
});

test("required questions reject an empty submit without requesting statistics", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  render(<NflQuestion season={2026} />);
  const input = screen.getByLabelText<HTMLInputElement>("Your football question");
  expect(input.validity.valueMissing).toBe(true);
  const user = userEvent.setup();
  await user.click(input);
  await user.keyboard("{Enter}");
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Ask$/ }).disabled).toBe(true);
});
