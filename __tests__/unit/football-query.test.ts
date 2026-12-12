import { expect, test } from "vite-plus/test";
import { normalizePlayerSearch } from "../../src/lib/football/queries";

test("shared search validation normalizes literal text and bounds pagination", () => {
  expect(
    normalizePlayerSearch({
      query: " %_' OR 1=1 -- ",
      season: 2025,
      limit: 50,
      offset: 4000,
    }),
  ).toMatchObject({ query: "%_' or 1=1 --", limit: 50, offset: 4000 });
  expect(normalizePlayerSearch({ query: "  JOSÉ  " }).query).toBe("jose");
  for (const input of [
    { query: "a", limit: 51 },
    { query: "a", offset: 4001 },
    { query: "a", offset: -1 },
    { query: "a", season: 1919 },
    { query: "a", team: "21 OR 1=1" },
    { query: "x".repeat(129) },
  ])
    expect(() => normalizePlayerSearch(input)).toThrow();
});

test("shared search validation retains team, position and season scope", () => {
  expect(
    normalizePlayerSearch({
      query: " AJ  Brown ",
      season: 2024,
      team: "PHI",
      position: "WR",
    }),
  ).toMatchObject({
    query: "aj brown",
    season: 2024,
    team: "21",
    position: "WR",
  });
  expect(() => normalizePlayerSearch({ query: "", position: "QB OR TRUE" })).toThrow();
  expect(() => normalizePlayerSearch({ query: "", limit: 1.5 })).toThrow();
});
