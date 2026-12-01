import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, expect, test, vi } from "vitest";
import { NflExplorer } from "../../src/components/nfl-explorer";
import { NflQuestion } from "../../src/components/nfl-question";
import { NflTeams } from "../../src/components/nfl-teams";
import { NflGames } from "../../src/components/nfl-games";
import { MetricChart } from "../../src/components/nfl/metric-chart";
import { TeamRoster } from "../../src/components/nfl/team-roster";
import { games, home, away, player } from "../../__tests__/fixtures/ui/football";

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

test("agents can choose filters, page results and navigate seasons", async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify(initial), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  render(
    <NflExplorer initial={initial} season={2026} seasons={[2026, 2025]} teams={[home, away]} />,
  );
  names(["Position", "Team", "Season", "Previous", "Next"]);
  await change("Next", "press");
  await waitFor(() =>
    expect(fetcher).toHaveBeenLastCalledWith(
      expect.stringContaining("offset=25"),
      expect.anything(),
    ),
  );
  await screen.findByText("26–26 of 30");
  await change("Previous", "press");
  await screen.findByText("1–1 of 30");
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
  // Filters are kept in the address without a navigation.
  expect(location.search).toContain("position=QB");
  expect(push).not.toHaveBeenCalled();
  await change("Season", "setValue", ["2025"]);
  expect(push).toHaveBeenCalledWith(
    "/nfl/players?season=2025&position=QB&team=991",
    expect.anything(),
  );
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
  // The statistic picker is searchable: its items are listed while it is open.
  await change("Explore a statistic", "setQuery", ["after contact"]);
  await change("Explore a statistic", "setOpen", [true]);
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

test("the team directory lists every club in its division with its record", async () => {
  render(
    <NflTeams
      teams={[home, away]}
      games={[{ ...games[1], completed: true, awayScore: 7, homeScore: 0 }]}
      season={2026}
    />,
  );
  const division = screen.getByRole("table", {
    name: "Test Division standings",
  });
  expect(division.textContent).toContain("1-0");
  expect(division.textContent).toContain("0-1");
  expect(division.textContent).toContain("+7");
  expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toContain(
    "/nfl/teams/991?season=2026",
  );
});

test("the week picker moves by keyboard and by agent and restores focus", async () => {
  render(
    <NflGames
      games={[
        ...games,
        {
          ...games[1],
          id: "future",
          week: 2,
          completed: false,
          date: "2027-01-01",
        },
      ]}
      teams={[home, away]}
      asOfDate="2026-10-01"
    />,
  );
  names(["Previous week", "Week", "Next week"]);
  const user = userEvent.setup();
  const week = screen.getByRole("combobox", { name: "Week" });
  const before = week.textContent;
  week.focus();
  await user.keyboard("{Enter}{ArrowDown}{Enter}");
  expect(document.activeElement).toBe(week);
  expect(week.textContent).not.toBe(before);
  await change("Week", "setValue", ["Preseason 1"]);
  expect(week.textContent).toContain("Preseason 1");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Previous week" }).disabled).toBe(
    true,
  );
  await user.click(screen.getByRole("button", { name: "Next week" }));
  expect(week.textContent).toContain("Week 2");
  expect(location.search).toContain("week=REG-2");
});

test("chart statistics are named choices for agents", async () => {
  render(
    <MetricChart
      label="Career"
      series={[
        {
          key: "yards",
          label: "Passing yards",
          kind: "count",
          points: [{ label: "2026", value: 300 }],
        },
        {
          key: "tds",
          label: "Touchdowns",
          kind: "count",
          points: [{ label: "2026", value: 5 }],
        },
      ]}
    />,
  );
  names(["Career statistic"]);
  await change("Career statistic", "setValue", ["Touchdowns"]);
  expect(screen.getByRole("combobox", { name: "Career statistic" }).textContent).toContain(
    "Touchdowns",
  );
});

test("the roster filter is one radio group that narrows the tables", async () => {
  render(
    <TeamRoster
      teamName="TEST Home Club"
      season={2026}
      players={[player, { ...player, id: "99010", name: "TEST Kicker", position: "K" }]}
    />,
  );
  names(["Position group"]);
  expect(screen.getByRole("region", { name: "TEST Home Club Kickers" })).toBeTruthy();
  await change("Position group", "setValue", ["QB"]);
  expect(screen.queryByRole("region", { name: "TEST Home Club Kickers" })).toBeNull();
  expect(screen.getByRole("region", { name: "TEST Home Club Quarterbacks" })).toBeTruthy();
  expect(screen.getByRole("radio", { name: "QB" }).getAttribute("aria-checked")).toBe("true");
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
