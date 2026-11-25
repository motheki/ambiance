import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  hexColor,
  teamStyle,
  number,
  seasonValue,
  validId,
  hasChartData,
  gameStatus,
  imageUrl,
} from "../../src/components/nfl-ui";
import { careerSeries, metricSeries, playerGameSeries } from "../../src/components/nfl-series";
import { searchUrl } from "../../src/components/use-nfl-search";
import type { NflPlayer, NflGame, PlayerProfile } from "../../src/lib/nfl-types";
const file = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
describe("UI data safety", () => {
  test("missing, nonfinite and zero values remain distinct", () => {
    expect(number(null)).toBe("—");
    expect(number(undefined)).toBe("—");
    expect(number(NaN)).toBe("—");
    expect(number(Infinity)).toBe("—");
    expect(number(0)).toBe("0");
  });
  test("only full hex colors enter CSS; text tokens stay separate", () => {
    expect(hexColor("004c54")).toBe("#004C54");
    expect(hexColor("#FFFFFF")).toBe("#FFFFFF");
    for (const color of [
      "red",
      "#fff",
      "#123456; color:red",
      "url(https://example.com)",
      "</style>",
    ])
      expect(hexColor(color)).toBeUndefined();
    expect(teamStyle()).toEqual({});
    expect(file("src/app/globals.css")).toContain("--team-chart: color-mix");
    expect(file("src/app/globals.css")).toContain("--team-accent:");
  });
  test("season and numeric ESPN identifiers validate strictly", () => {
    expect(seasonValue("1920", 2026)).toBe(1920);
    expect(seasonValue(undefined, 2026)).toBeUndefined();
    for (const season of ["1919", "2027", "2026x", "", ["2025", "2026"]])
      expect(() => seasonValue(season, 2026)).toThrow();
    expect(validId("3139477")).toBe(true);
    expect(validId("KC")).toBe(false);
    expect(validId("1 OR 1=1")).toBe(false);
  });
  test("scores alone never imply a completed game", () => {
    expect(gameStatus({ homeScore: 7, awayScore: 0, completed: false } as NflGame)).not.toBe(
      "Final",
    );
  });
  test("image URLs reject executable and insecure protocols", () => {
    expect(imageUrl("javascript:alert(1)")).toBeUndefined();
    expect(imageUrl("http://example.com/a.png")).toBeUndefined();
    expect(imageUrl("https://example.com/a.png")).toBe("https://example.com/a.png");
  });
});
describe("bounded search", () => {
  test("calls server GET with encoded filters and capped pagination", () => {
    const url = new URL(
      searchUrl({
        query: " O'Neal & Smith ",
        season: 2026,
        position: "QB",
        offset: 100000,
        limit: 100000,
      }),
      "https://example.com",
    );
    expect(url.pathname).toBe("/api/nfl/players");
    expect(url.searchParams.get("query")).toBe("O'Neal & Smith");
    expect(url.searchParams.get("limit")).toBe("25");
    expect(url.searchParams.get("offset")).toBe("4000");
  });
  test("main pages never load the full dataset; client never loads WASM", () => {
    for (const page of ["src/app/page.tsx", "src/app/nfl/page.tsx", "src/app/nfl/players/page.tsx"])
      expect(file(page)).not.toContain("getNflDataset");
    expect(file("src/components/home-panels.tsx")).not.toContain("getNflDataset");
    expect(file("src/components/nfl-snapshot.tsx")).not.toContain("getNflDataset");
    expect(file("src/components/use-nfl-search.ts")).not.toMatch(/wasm|Worker/);
    expect(file("src/components/use-nfl-search.ts")).toContain("controller.abort()");
  });
});
describe("chart integrity", () => {
  test("missing data does not render a chart but observed zero does", () => {
    expect(hasChartData([{ label: "2026", value: null }])).toBe(false);
    expect(hasChartData([{ label: "2026", value: 0 }])).toBe(true);
  });
  test("career is chronological and preserves nulls", () => {
    const rows = [
      { season: 2026, passingYards: null },
      { season: 2025, passingYards: 0 },
    ] as NflPlayer[];
    expect(careerSeries(rows)[0].points).toEqual([
      { label: "2025", value: 0 },
      { label: "2026", value: null },
    ]);
    expect(rows[0].season).toBe(2026);
  });
  test("metric categories cannot silently collide or fill missing values", () => {
    const metric = {
      category: "passing",
      key: "yards",
      label: "Yards",
      value: 12,
      displayValue: "12",
    };
    const result = metricSeries([
      { label: "W1", metrics: [metric] },
      { label: "W2", metrics: [{ ...metric, category: "rushing", value: 0 }] },
    ]);
    expect(result).toHaveLength(2);
    expect(result[0].points[1].value).toBeNull();
    expect(result[1].points[1].value).toBe(0);
  });
  test("the season game log keeps every appearance and its season type label", () => {
    const games = Array.from({ length: 8 }, (_, i) => ({
      id: String(i),
      week: i + 1,
      seasonType: i === 7 ? "POST" : "REG",
    }));
    const profile = {
      games,
      gameStats: games.map((g, i) => ({
        gameId: g.id,
        date: `2026-10-${10 + i}`,
        metrics: [
          {
            category: "passing",
            key: "yards",
            label: "Yards",
            value: i,
            displayValue: null,
          },
        ],
      })),
    } as PlayerProfile;
    const result = playerGameSeries(profile);
    expect(result[0].points).toHaveLength(games.length);
    expect(result[0].points.at(-1)!.label).toBe("POST W8");
  });
  test("charts are lazy, accessible and do not interpolate gaps", () => {
    expect(file("src/components/nfl-trends.tsx")).toContain("dynamic(");
    expect(file("src/components/nfl-trends.tsx")).toContain("hasChartData");
    expect(file("src/components/nfl-trend-chart.tsx")).toContain("accessibilityLayer");
    expect(file("src/components/nfl-trend-chart.tsx")).toContain("connectNulls={false}");
    expect(file("src/components/nfl-trends.tsx")).toContain("View chart data");
  });
});
test("every data route retains a Suspense shell", () => {
  for (const path of [
    "page.tsx",
    "nfl/page.tsx",
    "nfl/players/page.tsx",
    "nfl/players/[id]/page.tsx",
    "nfl/teams/page.tsx",
    "nfl/teams/[id]/page.tsx",
    "nfl/games/page.tsx",
    "nfl/games/[id]/page.tsx",
    "nfl/leaders/page.tsx",
  ])
    expect(file(`src/app/${path}`)).toContain("<DataReveal fallback=");
  expect(file("src/components/page-transition.tsx")).toMatch(/<Suspense\s+fallback=/);
});
