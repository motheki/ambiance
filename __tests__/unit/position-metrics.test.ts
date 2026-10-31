import { describe, expect, test } from "bun:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  relevantMetrics,
  contextMetrics,
  positionGroup,
  footballUnit,
} from "../../src/lib/football/position-metrics";
import {
  playerMetrics,
  playerGameSeries,
  careerSeries,
} from "../../src/components/nfl-series";
import { number, height, metricNumber } from "../../src/components/nfl-ui";
import {
  Metrics,
  PlayerTable,
  SeasonFallback,
} from "../../src/components/nfl-shared";
import { player, playerProfile, metric } from "../fixtures/ui/football";

describe("position-specific presentation", () => {
  test("game units recognize position aliases and retain unknown positions", () => {
    for (const position of [
      "QB",
      "RB",
      "FB",
      "HB",
      "WR",
      "TE",
      "C",
      "OT",
      "LG",
    ])
      expect(footballUnit(position)).toBe("Offense");
    for (const position of [
      "CB",
      "DB",
      "SAF",
      "SS",
      "LB",
      "OLB",
      "DE",
      "DT",
      "EDGE",
    ])
      expect(footballUnit(position)).toBe("Defense");
    for (const position of ["K", "PK", "P", "LS"])
      expect(footballUnit(position)).toBe("Special teams");
    expect(footballUnit(" cb ")).toBe("Defense");
    for (const position of [undefined, null, "", "UNK"])
      expect(footballUnit(position)).toBe("Other positions");
  });
  const mixed = [
    metric("passingYards", 10, "passing"),
    metric("receivingYards", 20, "receiving"),
    metric("rushingYards", 30, "rushing"),
    metric("soloTackles", 2, "defensive"),
    metric("fieldGoalsMade", 0, "kicking"),
    metric("punts", 1, "punting"),
  ];
  test("role filters preserve raw facts and observed zero", () => {
    const before = JSON.stringify(mixed);
    expect(relevantMetrics(mixed, "QB").map((m) => m.key)).toEqual([
      "passingYards",
      "rushingYards",
    ]);
    expect(relevantMetrics(mixed, "TE").map((m) => m.key)).toEqual([
      "receivingYards",
    ]);
    expect(relevantMetrics(mixed, "CB").map((m) => m.key)).toEqual([
      "soloTackles",
    ]);
    expect(relevantMetrics(mixed, "PK").map((m) => m.value)).toEqual([0]);
    expect(relevantMetrics(mixed, "P").map((m) => m.key)).toEqual(["punts"]);
    expect(JSON.stringify(mixed)).toBe(before);
    expect(positionGroup(" olb ")).toBe("DEF");
    expect(positionGroup("LT")).toBe("OL");
  });
  test("advanced metrics and snaps follow role; draft/combine stay separate", () => {
    const rows = [
      metric("ngs_air_yards", 7.125, "ngs_passing"),
      metric("ngs_separation", 2.2, "ngs_receiving"),
      metric("pfr_pressures", 3, "pfr_defensive"),
      metric("offenseSnaps", 50, "snaps"),
      metric("defenseSnaps", 0, "snaps"),
      metric("fortyYardDash", 4.5, "combine"),
      metric("draftYear", 2020, "draft"),
    ];
    expect(relevantMetrics(rows, "QB").map((m) => m.key)).toEqual([
      "ngs_air_yards",
      "offenseSnaps",
    ]);
    expect(relevantMetrics(rows, "DE").map((m) => m.key)).toEqual([
      "pfr_pressures",
      "defenseSnaps",
    ]);
    expect(contextMetrics(rows).map((m) => m.category)).toEqual([
      "combine",
      "draft",
    ]);
    expect(
      relevantMetrics(rows, "UNK").some((m) => m.category === "combine"),
    ).toBe(false);
  });
  test("player headlines and charts omit irrelevant position metrics", () => {
    const qb = { ...player, receivingYards: 7, receivingTds: 1 };
    expect(playerMetrics(qb).some((m) => m.key === "receivingYards")).toBe(
      false,
    );
    expect(
      careerSeries([qb], "QB").some(
        (series) => series.key === "receivingYards",
      ),
    ).toBe(false);
    expect(
      playerMetrics({ ...player, position: "K" }, mixed).map((m) => m.key),
    ).toEqual(["games", "fieldGoalsMade"]);
    const profile = {
      ...playerProfile,
      gameStats: [{ ...playerProfile.gameStats[0], metrics: mixed }],
    };
    expect(playerGameSeries(profile).map((series) => series.key)).toEqual([
      "passing:passingYards",
      "rushing:rushingYards",
    ]);
    const html = renderToStaticMarkup(
      h(PlayerTable, { players: [qb], season: 2026 }),
    );
    expect(html).toContain("Season production");
    expect(html).toContain("Passing yards");
    expect(html).not.toContain("Receiving yards");
  });
  test("career cards retain totals using the warehouse category contract", () => {
    const html = renderToStaticMarkup(
      h(Metrics, {
        title: "Career totals",
        metrics: relevantMetrics(
          playerProfile.careerMetrics,
          playerProfile.player.position,
        ),
      }),
    );
    const career = html.split("Career totals")[1];
    expect(career).toContain("Passing yards · passing");
    expect(career).toContain("335");
    expect(career).not.toContain("Metrics unavailable");
  });
  test("directory and team rows expose defensive and kicking production without mixing roles", () => {
    const summaries = [
      metric("soloTackles", 82, "defensive"),
      metric("fieldGoalsMade", 31, "kicking"),
    ];
    const defender = {
      ...player,
      id: "99002",
      name: "TEST Defender",
      position: "LB",
      summaryMetrics: summaries,
    };
    const kicker = {
      ...player,
      id: "99003",
      name: "TEST Kicker",
      position: "K",
      summaryMetrics: summaries,
    };
    expect(playerMetrics(defender).map((m) => m.key)).toEqual([
      "games",
      "soloTackles",
    ]);
    expect(playerMetrics(kicker).map((m) => m.key)).toEqual([
      "games",
      "fieldGoalsMade",
    ]);
    expect(
      playerMetrics({ ...player, summaryMetrics: summaries }).some(
        (m) => m.key === "soloTackles",
      ),
    ).toBe(false);
    const html = renderToStaticMarkup(
      h(PlayerTable, { players: [defender, kicker], season: 2026 }),
    );
    expect(html).toContain("82");
    expect(html).toContain("31");
    expect(html).not.toContain("View position statistics");
    expect(html).not.toContain("Passing yards");
  });
});

describe("human-readable measurement formatting", () => {
  test("raw numeric display text cannot bypass two-decimal precision", () => {
    expect(number(1234.56789)).toBe("1,234.57");
    expect(number(-0.000001)).toBe("0");
    expect(metricNumber(64.123456, "64.123456%")).toBe("64.12%");
    expect(metricNumber(null, "1.123456/2.765432")).toBe("1.12/2.77");
    const html = renderToStaticMarkup(
      h(Metrics, {
        metrics: [
          { ...metric("rating", 99.123456), displayValue: "99.123456" },
        ],
      }),
    );
    expect(html).toContain("99.12");
    expect(html).not.toContain("99.123456");
  });
  test("inches, feet strings, and floating-point artifacts share one height display", () => {
    expect(height("74.0")).toBe("6′ 2″");
    expect(height("6.0' 1.999999999\"")).toBe("6′ 2″");
    expect(height("5-11")).toBe("5′ 11″");
    expect(height("6 ft 2 in")).toBe("6′ 2″");
    expect(height(71.999999999)).toBe("6′ 0″");
    expect(height(null)).toBeNull();
    expect(height("unknown")).toBeNull();
    expect(height("999 inches")).toBeNull();
  });
  test("a season fallback is visible and names both seasons", () => {
    const html = renderToStaticMarkup(
      h(SeasonFallback, { value: { requested: 2026, selected: 2023 } }),
    );
    expect(html).toContain("Showing 2023");
    expect(html).toContain("requested 2026 season");
    expect(html).toContain('role="alert"');
  });
});
