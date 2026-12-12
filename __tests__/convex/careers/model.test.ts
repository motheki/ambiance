import { describe, expect, test } from "vite-plus/test";
import {
  careerLines,
  filledSeason,
  headshotAsset,
  nameKey,
  pageIdentity,
  pageTables,
  samePlayer,
  slugCandidates,
} from "../../../convex/careers/model";
import type { NflPlayer } from "../../../src/lib/nfl-types";
import {
  HEADSHOT,
  MISSING_PAGE,
  careerPage,
  headshotUrl,
  passing,
  rushing,
  type Table,
} from "../../fixtures/career-page";

const lines = (tables: Table[], last = 2026) =>
  careerLines(pageTables(careerPage("Synthetic Passer", tables)), last);
const table = (title: string, headers: string, rows: Table["rows"]): Table => ({
  title,
  headers: ["YEAR", "TEAM", "G", ...headers.split("|")],
  rows,
});

describe("career page tables", () => {
  test("reads each table under its heading, decoding cells and skipping markup", () => {
    const [first] = pageTables(
      '<h3 class="x">Kick&nbsp;Return</h3><table><tr><th>YEAR</th><th>FG ATT</th></tr>' +
        "<tr><td> <a href='#'>1965</a>\n</td><td>R&amp;D &#39;x&#x27;</td></tr></table>",
    );
    expect(first).toEqual({
      title: "Kick Return",
      headers: ["YEAR", "FG ATT"],
      rows: [["1965", "R&D 'x'"]],
    });
  });

  test("a season line holds the additive columns, newest first, without the total row", () => {
    expect(lines([...careerPageTables()])).toEqual([
      {
        season: 1966,
        games: 14,
        stats: {
          "fumbles/fumbles": 7,
          "passing/completions": 156,
          "passing/interceptions": 3,
          "passing/passingAttempts": 251,
          "passing/passingTouchdowns": 14,
          "passing/passingYards": 2257,
          "passing/sackYardsLost": 183,
          "passing/sacksTaken": 26,
          "rushing/rushingAttempts": 21,
          "rushing/rushingTouchdowns": 2,
          "rushing/rushingYards": 104,
        },
      },
      {
        season: 1965,
        games: 12,
        stats: {
          "passing/completions": 100,
          "passing/interceptions": 9,
          "passing/passingAttempts": 200,
          "passing/passingTouchdowns": 10,
          "passing/passingYards": 1500,
          // Yards lost were kept before sacks were counted: the 0 is not a count.
          "passing/sackYardsLost": 120,
          "rushing/rushingAttempts": 18,
          "rushing/rushingTouchdowns": 0,
          "rushing/rushingYards": -4,
        },
      },
    ]);
  });

  test("a blank or zero row is not a record, and a printed 0 is kept only beside one", () => {
    const [season] = lines([
      passing([[1970, "Synthetic Club", 14, 0, 0, "", 0, "", "", 0, 0, 0, 0, 0, 0, 0, ""]]),
      rushing([[1970, "Synthetic Club", 14, "", "", "", "", "", "", "", "", "", ""]]),
      table("Receiving", "REC|YDS|AVG|LNG|TD", [[1970, "Synthetic Club", 14, 1, -13, -13, -13, 0]]),
      table("Punt Return", "RET|YDS|FC", [[1970, "Synthetic Club", 14, 0, 0, 1]]),
      table("Kicking", "FGM|FG ATT|PCT", [[1970, "Synthetic Club", 14, 0, 0, ""]]),
      table("Punting", "PUNTS|YDS|IN 20", [[1970, "Synthetic Club", 14, 68, 2979, 0]]),
    ]);
    expect(season).toEqual({
      season: 1970,
      games: 14,
      stats: {
        "punting/puntYards": 2979,
        "punting/punts": 68,
        "receiving/receivingTouchdowns": 0,
        "receiving/receivingYards": -13,
        "receiving/receptions": 1,
      },
    });
  });

  test("defensive counts the league did not keep yet are unknown, not zero", () => {
    const defense = (rows: Table["rows"]) =>
      table("Defense", "Total|Solo|AST|SCK|SFTY|PDEF|INT|TDS|YDS", rows);
    expect(
      lines([
        defense([
          [1990, "Synthetic Club", 16, 0, 0, 0, 10.5, 0, 0, 1, 1, -3],
          [1982, "Synthetic Club", 9, 24, 22, 2, 7.5, 0, 2, "", "", ""],
          [1981, "Synthetic Club", 16, 51, 46, 5, 9, 0, 4, 2, 0, 0],
          [1969, "Synthetic Club", 13, 0, 0, 0, 0, 1, 0, "", "", ""],
        ]),
      ]),
    ).toEqual([
      {
        season: 1990,
        games: 16,
        stats: {
          "defensive/defensiveInterceptions": 1,
          "defensive/interceptionYards": -3,
          "defensive/sacks": 10.5,
        },
      },
      {
        season: 1982,
        games: 9,
        stats: {
          "defensive/passesDefended": 2,
          "defensive/sacks": 7.5,
          "defensive/soloTackles": 22,
        },
      },
      {
        season: 1981,
        games: 16,
        stats: {
          "defensive/defensiveInterceptions": 2,
          "defensive/interceptionYards": 0,
          "defensive/passesDefended": 4,
          // Sacks were not an official count before 1982.
          "defensive/soloTackles": 46,
        },
      },
      { season: 1969, games: 13, stats: {} },
    ]);
  });

  test("a season split between two clubs is one line: totals and games are added", () => {
    const row = (team: string, games: number, attempts: number, yards: number) => [
      1989,
      team,
      games,
      attempts,
      yards,
      4,
      47,
      5,
      0,
      0,
      0,
      0,
      0,
    ];
    expect(
      lines([
        rushing([row("Synthetic North", 11, 169, 669), row("Synthetic South", 5, 81, 246)]),
        table("Receiving", "REC|YDS|TD", [
          [1989, "Synthetic North", 11, 18, 162, 1],
          [1989, "Synthetic South", 5, 22, 261, 1],
        ]),
      ]),
    ).toEqual([
      {
        season: 1989,
        games: 16,
        stats: {
          "receiving/receivingTouchdowns": 2,
          "receiving/receivingYards": 423,
          "receiving/receptions": 40,
          "rushing/rushingAttempts": 250,
          "rushing/rushingTouchdowns": 10,
          "rushing/rushingYards": 915,
        },
      },
    ]);
  });

  test("rows outside the league's seasons, unknown tables and junk cells are ignored", () => {
    expect(
      lines(
        [
          rushing([
            [2031, "Synthetic Club", 14, 10, 10, 1, 1, 1, 0, 0, 0, 0, 0],
            [1919, "Synthetic Club", 14, 10, 10, 1, 1, 1, 0, 0, 0, 0, 0],
            ["19x5", "Synthetic Club", 14, 10, 10, 1, 1, 1, 0, 0, 0, 0, 0],
            [1975, "Synthetic Club", "n/a", 10, "1e3", 1, 1, "--", 0, 0, 0, 0, 0],
          ]),
          table("Splits", "ATT|YDS", [[1975, "Synthetic Club", 14, 99, 99]]),
          table("constructor", "ATT|YDS", [[1975, "Synthetic Club", 14, 99, 99]]),
        ],
        2026,
      ),
    ).toEqual([{ season: 1975, games: null, stats: { "rushing/rushingAttempts": 10 } }]);
  });
});

function careerPageTables(): Table[] {
  return [
    passing([
      [
        1966,
        "Synthetic Club",
        14,
        251,
        156,
        62.2,
        "2,257",
        9,
        83,
        14,
        3,
        61,
        24.3,
        0,
        26,
        183,
        105,
      ],
      [1965, "Synthetic Club", 12, 200, 100, 50, 1500, 7.5, 77, 10, 9, 0, 0, 0, 0, 120, 70],
      ["TOTAL", "", 26, 451, 256, 56.8, 3757, 8.3, 83, 24, 12, 61, 13.5, 0, 26, 303, 88],
    ]),
    rushing([
      [1966, "Synthetic Club", 14, 21, 104, 5, 21, 2, 0, 0, 0, 0, 0],
      [1965, "Synthetic Club", 12, 18, -4, -0.2, 8, 0, 0, 0, 0, 0, 0],
    ]),
    table("Fumbles", "FUM|LOST|FF", [
      [1966, "Synthetic Club", 14, 7, 0, ""],
      [1965, "Synthetic Club", 12, "", "", ""],
    ]),
  ];
}

describe("whose page it is", () => {
  const player = { name: "Synthetic Passer", headshot: HEADSHOT };

  test("a page is the player's with their name and the roster's own headshot", () => {
    const page = pageIdentity(careerPage("Synthetic Passer"))!;
    expect(page.name).toBe("Synthetic Passer");
    expect(samePlayer(page, player)).toBe(true);
  });

  test("a namesake's page and a shared image under another name are both refused", () => {
    expect(
      samePlayer(pageIdentity(careerPage("Synthetic Passer", [], "otherhead00002"))!, player),
    ).toBe(false);
    expect(samePlayer(pageIdentity(careerPage("Synthetic Punter"))!, player)).toBe(false);
  });

  test("names match across case, accents, punctuation and a generational suffix", () => {
    expect(nameKey("D.J. O'Néal Jr.")).toBe(nameKey("dj oneal"));
    expect(nameKey("Ken Smith III")).toBe(nameKey("Ken Smith"));
    expect(nameKey("Ken Smith")).not.toBe(nameKey("Kenny Smith"));
  });

  test("the page served for an unknown address has no identity", () => {
    expect(pageIdentity(MISSING_PAGE)).toBeNull();
    expect(pageIdentity("<html><body>blocked</body></html>")).toBeNull();
  });

  test("only the league's own image addresses name a headshot", () => {
    expect(headshotAsset(headshotUrl())).toBe(HEADSHOT);
    expect(headshotAsset(`https://example.org/league/${HEADSHOT}`)).toBeNull();
    expect(headshotAsset("https://static.www.nfl.com/image/private/none.png")).toBeNull();
    expect(headshotAsset(null)).toBeNull();
  });

  test("a name gives a bounded list of addresses, numbered for namesakes", () => {
    expect(slugCandidates("D.J. O'Néal Jr.")).toEqual([
      "d-j-o-neal-jr",
      "d-j-o-neal-jr-2",
      "d-j-o-neal-jr-3",
      "d-j-o-neal-jr-4",
    ]);
    // A name can never leave the players' own part of the site.
    expect(slugCandidates("../../admin?x=1#")).toEqual([
      "admin-x-1",
      "admin-x-1-2",
      "admin-x-1-3",
      "admin-x-1-4",
    ]);
    expect(slugCandidates("???")).toEqual([]);
    expect(slugCandidates("a".repeat(80))).toEqual([]);
  });
});

describe("a filled season", () => {
  const roster: NflPlayer = {
    id: "roster-" + "a".repeat(20),
    name: "Synthetic Passer",
    position: "QB",
    team: "9",
    jersey: null,
    height: null,
    weight: null,
    college: null,
    headshot: headshotUrl(),
    status: null,
    season: 1966,
    games: null,
    passingYards: null,
    passingTds: null,
    interceptions: null,
    rushingYards: null,
    rushingTds: null,
    receivingYards: null,
    receivingTds: null,
    receptions: null,
    targets: null,
    fantasyPoints: null,
    rating: null,
  };

  test("gives the roster entry the season's games and totals, and a passer rating", () => {
    const [line] = lines(careerPageTables());
    const season = filledSeason(roster, line);
    expect(season.player).toMatchObject({
      id: roster.id,
      team: "9",
      games: 14,
      passingYards: 2257,
      passingTds: 14,
      interceptions: 3,
      rushingYards: 104,
      rushingTds: 2,
      // Never recorded for the era: unknown, not zero.
      receptions: null,
      targets: null,
      fantasyPoints: null,
    });
    const value = (key: string) => season.metrics.find((m) => m.key === key)?.value;
    expect(value("passingAttempts")).toBe(251);
    expect(value("fumbles")).toBe(7);
    expect(value("passerRating")).toBeCloseTo(105, 0);
    expect(season.totals.some((m) => m.key === "passerRating")).toBe(false);
  });
});
