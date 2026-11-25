import { render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { StatSpider, type SpiderAxis } from "../../src/components/stat-spider";

vi.mock("next/dynamic", () => ({
  default: () => () => <div data-testid="radar" />,
}));

const axis = (key: string, percentile: number | null, note?: string): SpiderAxis => ({
  key,
  label: `Statistic ${key}`,
  short: key,
  display: percentile === null ? "—" : String(percentile * 10),
  percentile,
  note,
});

test("every axis is listed with its value; an unranked one is a dash, never zero", () => {
  render(
    <StatSpider
      title="Percentile profile"
      description="How the player ranks"
      comparison="NFL quarterbacks, 2025 regular season"
      axes={[axis("a", 91.6), axis("b", 40), axis("c", 0), axis("d", null, "Below 50 attempts")]}
    />,
  );
  expect(screen.getByRole("heading", { name: "Percentile profile" })).toBeTruthy();
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows).toHaveLength(4);
  expect(
    within(rows[0])
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual(["Statistic a", "916", "92"]);
  // A true 0th percentile is a rank; a missing rank is not.
  expect(within(rows[2]).getAllByRole("cell")[2].textContent).toBe("0");
  expect(
    within(rows[3])
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual(["Statistic dBelow 50 attempts", "—", "—"]);
  expect(
    screen.getByText("Percentile rank among NFL quarterbacks, 2025 regular season · 100 is best"),
  ).toBeTruthy();
  expect(screen.queryByText("Not enough ranked statistics")).toBeNull();
});

test("fewer than three ranked axes shows no polygon, but still the table", () => {
  render(
    <StatSpider
      title="Percentile profile"
      description="How the player ranks"
      comparison="NFL punters, 1994 regular season"
      axes={[axis("a", 50), axis("b", 60), axis("c", null, "Not recorded")]}
    />,
  );
  expect(screen.getByText("Not enough ranked statistics")).toBeTruthy();
  expect(screen.getAllByRole("row")).toHaveLength(4);
});
