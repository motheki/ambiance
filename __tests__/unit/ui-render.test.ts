import { describe, expect, test } from "vite-plus/test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NflBarChart from "../../src/components/nfl/nfl-bar-chart";
import { MetricChart } from "../../src/components/nfl/metric-chart";
import { Metrics } from "../../src/components/nfl-shared";
import {
  STAT_CATEGORIES,
  metricLookup,
  passerRating,
  playerLookup,
} from "../../src/components/nfl/stat-columns";
import { statCell, StatLineTables } from "../../src/components/nfl/stat-table";
import { player, metric } from "../fixtures/ui/football";

// Responsive Recharts SVG layout requires a browser. These SSR tests exercise
// actual component composition; the browser pass verifies hydrated charts.
describe("actual chart components render safe semantic HTML", () => {
  test("the bar chart exposes an accessible name and the clamped team accent", () => {
    const bar = renderToStaticMarkup(
      h(NflBarChart, {
        points: [{ label: "W1", value: 0 }],
        label: "Test passing yards",
        kind: "count",
      }),
    );
    expect(bar).toContain('role="group"');
    expect(bar).toContain('aria-label="Test passing yards bar chart"');
    expect(bar).toContain("--color-value: var(--team-chart, var(--chart-1))");
  });
  test("missing-only series render an empty state, not a chart", () => {
    const html = renderToStaticMarkup(
      h(MetricChart, {
        label: "Career",
        series: [
          {
            key: "yards",
            label: "Yards",
            kind: "count",
            points: [{ label: "2026", value: null }],
          },
        ],
      }),
    );
    expect(html).toContain("No values to chart");
    expect(html).not.toContain('data-slot="chart"');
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
    expect([...html.matchAll(/<dt[^>]*>(.*?)<\/dt>/g)].map((match) => match[1])).toEqual([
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
        metrics: [metric("yards", 0), metric("negative", -5), metric("missing", null)],
      }),
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toMatch(/>0</);
    expect(html).toMatch(/>-5</);
    expect(html).toContain("—");
  });
});

describe("statistic columns", () => {
  test("totals prefer published values and never fill gaps with zero", () => {
    const get = metricLookup([
      metric("passingYards", 0, "passing"),
      metric("passingYards", 900, "pfr_passing"),
      metric("sacks", null, "defensive"),
      metric("sacks", 2.5, "defensive"),
    ]);
    expect(get("passingYards")).toBe(0);
    expect(get("sacks")).toBe(2.5);
    expect(get("missing")).toBeNull();
    const sacks = STAT_CATEGORIES.defense.columns.find((column) => column.id === "sk")!;
    expect(statCell(sacks, get)).toBe("2.5");
    const att = STAT_CATEGORIES.passing.columns.find((column) => column.id === "avg")!;
    // A rate with no attempts is unavailable, not zero.
    expect(statCell(att, get)).toBe("—");
  });
  test("rates and ratings use one decimal; percentages carry a sign", () => {
    const get = metricLookup([
      metric("completions", 282, "passing"),
      metric("passingAttempts", 380, "passing"),
      metric("passingYards", 3095, "passing"),
      metric("passingTouchdowns", 29, "passing"),
      metric("interceptions", 6, "passing"),
    ]);
    const column = (id: string) => STAT_CATEGORIES.passing.columns.find((c) => c.id === id)!;
    expect(statCell(column("pct"), get)).toBe("74.2%");
    expect(statCell(column("avg"), get)).toBe("8.1");
    expect(statCell(column("yds"), get)).toBe("3,095");
    expect(statCell(column("rtg"), get)).toBe("116.7");
    expect(passerRating(1, 0, 0, 0, 0)).toBeNull();
    expect(passerRating(282, 380, 3095, 29, null)).toBeNull();
    // Per game turns totals into one-decimal averages and leaves rates alone.
    expect(statCell(column("yds"), get, 10)).toBe("309.5");
    expect(statCell(column("pct"), get, 10)).toBe("74.2%");
    expect(statCell(column("yds"), get, 0)).toBe("—");
  });
  test("season projections fall back to their own fields", () => {
    const get = playerLookup({ ...player, summaryMetrics: [] });
    expect(get("passingYards")).toBe(335);
    expect(get("passingTds")).toBe(0);
    expect(get("interceptions")).toBeNull();
  });
  test("stat line tables name each category and expand abbreviations", () => {
    const html = renderToStaticMarkup(
      h(StatLineTables, {
        categories: [STAT_CATEGORIES.rushing],
        label: "Test season",
        lines: [
          {
            key: "s",
            label: "2026",
            get: metricLookup([metric("rushingYards", -5, "rushing")]),
          },
        ],
      }),
    );
    expect(html).toContain('aria-label="Rushing, Test season"');
    expect(html).toContain('<abbr title="Yards per carry"');
    expect(html).toContain(">-5<");
  });
});
