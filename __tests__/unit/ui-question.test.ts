import { describe, expect, test } from "bun:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NflQuestion, QuestionAnswer } from "../../src/components/nfl-question";
import { SourceNotes } from "../../src/components/nfl-sources";
import { validId, playerHref } from "../../src/components/nfl-ui";
import type { NflQuestionResult } from "../../src/lib/nfl-question-types";

const answer: NflQuestionResult = {
  title: "Test player receiving yards",
  season: 2023,
  metric: { key: "receivingYards", label: "Receiving yards" },
  rows: [
    {
      playerId: "00-0000001",
      name: "Test <Player>",
      team: "TEST",
      position: "WR",
      value: 0,
      rank: 1,
    },
  ],
  explanation: "Imported regular-season records only.",
  sources: [],
};

describe("football question UI", () => {
  test("form communicates bounded question scope and selected season", () => {
    const html = renderToStaticMarkup(h(NflQuestion, { season: 2023 }));
    expect(html).toContain('for="football-question"');
    expect(html).toContain('aria-controls="football-answer"');
    expect(html).toContain("Defaults to 2023");
    expect(html).toContain("Regular season");
    expect(html).toContain('maxLength="200"');
  });

  test("answers preserve observed zero, escape source text, and link native player IDs", () => {
    const html = renderToStaticMarkup(h(QuestionAnswer, { result: answer }));
    expect(html).toContain("Test &lt;Player&gt;");
    expect(html).toContain("/players/00-0000001?season=2023");
    expect(html).toMatch(/>0<\/td>/);
    expect(html).toContain("2023 · REG");
    expect(html).toContain("Imported regular-season records only.");
  });

  test("missing answers remain empty rather than a zero statistic", () => {
    const html = renderToStaticMarkup(
      h(QuestionAnswer, { result: { ...answer, rows: [] } }),
    );
    expect(html).toContain("No matching statistics");
    expect(html).not.toContain("<table");
  });

  test("provenance refuses executable URLs and handles missing dates", () => {
    const html = renderToStaticMarkup(
      h(SourceNotes, {
        sources: [
          {
            name: "Test source",
            url: "javascript:alert(1)",
            retrievedAt: "invalid",
            rows: 0,
            license: "Test license",
          },
        ],
      }),
    );
    expect(html).not.toContain("javascript:");
    expect(html).toContain("Import date unavailable");
    expect(html).toContain("Test license");
  });

  test("native identifiers reach profiles while arbitrary paths remain invalid", () => {
    for (const id of ["00-0033873", "espn-1234", "2023_01_KC_DET", "3139477"])
      expect(validId(id)).toBe(true);
    for (const id of [
      "../../admin",
      "00-123",
      "2023_01_KC_DET/extra",
      "<script>",
    ])
      expect(validId(id)).toBe(false);
    expect(playerHref("00-0033873", 2023)).toBe(
      "/players/00-0033873?season=2023",
    );
  });
});
