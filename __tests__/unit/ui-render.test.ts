import { describe, expect, test } from "bun:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NflTrendChart from "../../src/components/nfl-trend-chart";
import ComparisonChart from "../../src/components/nfl-comparison-chart";
import { NflTrends } from "../../src/components/nfl-trends";
import { GameComparison } from "../../src/components/nfl-game-comparison";
import { Metrics, CoverageNote } from "../../src/components/nfl-shared";
import {
  careerSeries,
  playerGameSeries,
} from "../../src/components/nfl-series";
import {
  playerProfile,
  gameProfile,
  games,
  metric,
} from "../fixtures/ui/football";

// Responsive Recharts SVG layout requires a browser. These SSR tests exercise
// actual component composition; ui.spec.ts verifies six hydrated chart surfaces.
describe("actual chart components render safe semantic HTML", () => {
  test("line and comparison wrappers expose accessible names and semantic colors", () => {
    const line = renderToStaticMarkup(
      h(NflTrendChart, {
        points: [{ label: "W1", value: 0 }],
        label: "Test passing yards",
      }),
    );
    expect(line).toContain('role="group"');
    expect(line).toContain('aria-label="Test passing yards line chart"');
    expect(line).toContain("--color-value: var(--team-chart)");
    const bar = renderToStaticMarkup(
      h(ComparisonChart, {
        rows: [{ label: "TEST", value: 0, color: "var(--home-chart)" }],
        label: "Test comparison",
      }),
    );
    expect(bar).toContain('aria-label="Test comparison team comparison"');
    expect(bar).toContain('data-slot="chart"');
  });
  test("missing-only trend and comparison render empty state, not charts", () => {
    const trend = renderToStaticMarkup(
      h(NflTrends, {
        title: "Missing",
        description: "Test only",
        series: [
          {
            key: "yards",
            label: "Yards",
            points: [{ label: "2026", value: null }],
          },
        ],
      }),
    );
    expect(trend).toContain("Trend not available");
    expect(trend).not.toContain('data-slot="chart"');
    const comparison = renderToStaticMarkup(
      h(GameComparison, {
        profile: {
          ...gameProfile,
          teamStats: [{ teamId: "991", metrics: [metric("yards", null)] }],
        },
      }),
    );
    expect(comparison).toContain("Team comparison unavailable");
    expect(comparison).not.toContain('data-slot="chart"');
  });
  test("metric labels distinguish identical abbreviations and preserve team categories", () => {
    const html = renderToStaticMarkup(
      h(Metrics, {
        metrics: [
          ...["passing", "rushing", "receiving"].map((category) => ({
            ...metric("yards", 10, category),
            label: "YDS",
          })),
          { ...metric("totalYards", 30, "team"), label: "Total yards" },
          { ...metric("wins", 1, "record"), label: "Wins" },
          { ...metric("unknown", null, ""), label: "Unavailable" },
        ],
      }),
    );
    expect(
      [...html.matchAll(/<dt[^>]*>(.*?)<\/dt>/g)].map((match) => match[1]),
    ).toEqual([
      "YDS · passing",
      "YDS · rushing",
      "YDS · receiving",
      "Total yards · team",
      "Wins · record",
      "Unavailable",
    ]);
  });
  test("actual metric cards distinguish zero, negative, unavailable and escaped text", () => {
    const html = renderToStaticMarkup(
      h(Metrics, {
        title: "<script>not executable</script>",
        metrics: [
          metric("yards", 0),
          metric("negative", -5),
          metric("missing", null),
        ],
      }),
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toMatch(/>0</);
    expect(html).toMatch(/>-5</);
    expect(html).toContain("—");
    expect(renderToStaticMarkup(h(CoverageNote, { coverage: [] }))).toContain(
      "Partial coverage",
    );
  });
});

describe("synthetic series numerical integrity", () => {
  test("sorting is nonmutating and PRE/POST appearances never masquerade as REG career totals", () => {
    const before = JSON.stringify(playerProfile);
    const season = playerGameSeries(playerProfile)[0];
    expect(season.points.map((p) => p.value)).toEqual([
      100,
      0,
      null,
      300,
      40,
      -5,
      90,
    ]);
    expect(playerGameSeries(playerProfile, true)[0].points).toEqual(
      season.points.slice(-5),
    );
    expect(careerSeries(playerProfile.seasonStats)[0].points).toEqual([
      { label: "2024", value: null },
      { label: "2025", value: 0 },
      { label: "2026", value: 335 },
    ]);
    const reg = playerProfile.gameStats
      .filter(
        (row) => games.find((g) => g.id === row.gameId)?.seasonType === "REG",
      )
      .reduce((sum, row) => sum + (row.metrics[0].value ?? 0), 0);
    expect(reg).toBe(335);
    expect(playerProfile.careerMetrics[0].value).toBe(reg);
    expect(JSON.stringify(playerProfile)).toBe(before);
  });
  test("fractional and negative observations survive without rounding or filling gaps", () => {
    const profile = {
      ...playerProfile,
      gameStats: [
        { ...playerProfile.gameStats[0], metrics: [metric("yards", -0.125)] },
      ],
    };
    expect(playerGameSeries(profile)[0].points[0].value).toBe(-0.125);
  });
});
