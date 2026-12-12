import { describe, expect, test } from "vite-plus/test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BettingLines } from "../../src/components/betting-lines";

describe("betting lines", () => {
  const line = {
    provider: "DraftKings",
    spread: 3,
    openSpread: 3.5,
    total: 44.5,
    openTotal: 44.5,
    homeMoneyline: 142,
    openHomeMoneyline: 160,
    awayMoneyline: -170,
    openAwayMoneyline: -170,
  };
  const html = renderToStaticMarkup(
    h(BettingLines, {
      lines: [line] as never,
      home: { abbreviation: "NE", score: 10 },
      away: { abbreviation: "SEA", score: 13 },
    }),
  );
  const cell = (value: string) =>
    new RegExp(`<span class="block font-medium">${value}</span>`).test(html);

  test("markets are rows and each value stays on one line", () => {
    expect(html.match(/scope="row"/g)).toHaveLength(4);
    for (const label of ["Spread", "Total", "SEA ML", "NE ML"])
      expect(html).toContain(`>${label}</th>`);
    expect(html).toContain(">DraftKings</th>");
    expect(cell("SEA -3")).toBe(true);
    expect(cell("O/U 44.5")).toBe(true);
    expect(cell("\\+142")).toBe(true);
    // No cell opts back into wrapping, and the open line is never inline.
    expect(html).not.toContain("whitespace-normal");
    expect(html).not.toContain("(open");
  });

  test("the opening line shows only where it moved", () => {
    expect(html).toContain("open SEA -3.5");
    expect(html).toContain("open +160");
    expect(html.match(/>open /g)).toHaveLength(2);
  });

  test("a final game reports the result against the line", () => {
    expect(html).toContain("Push");
    expect(html).toContain("Under (23 points)");
  });
});
