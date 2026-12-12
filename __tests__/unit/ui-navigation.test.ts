import { describe, expect, test } from "vite-plus/test";
import { existsSync } from "node:fs";
import nextConfig from "../../next.config";
import {
  activeLeague,
  activeSection,
  LEAGUES,
  sectionCrumbs,
  sectionHref,
} from "../../src/components/layout/nav-config";
import { gameHref, nflHref, playerHref, teamHref } from "../../src/components/nfl-ui";

const root = new URL("../../", import.meta.url);
const pageFor = (href: string) =>
  new URL(`src/app${href === "/" ? "" : href}/page.tsx`, root).pathname;

describe("navigation config", () => {
  test("both leagues share one section structure and every entry is a real page", () => {
    for (const league of LEAGUES) {
      expect(league.sections[0]).toMatchObject({
        id: "overview",
        href: league.href,
      });
      for (const section of league.sections) {
        expect(section.href.startsWith(league.href)).toBe(true);
        expect(existsSync(pageFor(section.href)), `${section.href} has no page`).toBe(true);
      }
    }
    expect(LEAGUES.map((league) => league.id)).toEqual(["nfl", "college"]);
  });

  test("the active league and section follow the URL; overview matches only itself", () => {
    expect(activeLeague("/")).toBeUndefined();
    expect(activeLeague("/sources")).toBeUndefined();
    expect(activeLeague("/nfl/players/00-1")?.id).toBe("nfl");
    expect(activeLeague("/college")?.id).toBe("college");
    expect(activeLeague("/nflx")).toBeUndefined();
    expect(activeSection("/nfl")?.id).toBe("overview");
    expect(activeSection("/nfl/players")?.id).toBe("players");
    expect(activeSection("/nfl/players/00-1")?.id).toBe("players");
    expect(activeSection("/nfl/games/2024_01_KC_BAL")?.id).toBe("games");
    expect(activeSection("/college/players/101")?.id).toBe("players");
    expect(activeSection("/college/teams/1")?.id).toBe("teams");
    expect(activeSection("/college/games/401")?.id).toBe("games");
  });

  test("section links keep a valid season; breadcrumbs lead back up the hierarchy", () => {
    expect(sectionHref("/nfl/teams", "2024")).toBe("/nfl/teams?season=2024");
    expect(sectionHref("/nfl/teams", "20x4")).toBe("/nfl/teams");
    expect(sectionHref("/nfl/teams", null)).toBe("/nfl/teams");
    expect(sectionCrumbs("nfl", "teams", 2024)).toEqual([
      { label: "NFL", href: "/nfl?season=2024" },
      { label: "Teams", href: "/nfl/teams?season=2024" },
    ]);
    expect(sectionCrumbs("college")).toEqual([{ label: "College", href: "/college" }]);
  });

  test("NFL href helpers point under /nfl", () => {
    expect(playerHref("00-0033873", 2023)).toBe("/nfl/players/00-0033873?season=2023");
    expect(teamHref("KC")).toBe("/nfl/teams/KC");
    expect(gameHref("2024_01_KC_BAL")).toBe("/nfl/games/2024_01_KC_BAL");
    expect(nflHref("leaders", 2025)).toBe("/nfl/leaders?season=2025");
    expect(nflHref("")).toBe("/nfl");
  });
});

describe("moved routes", () => {
  test("old NFL URLs and the college search redirect permanently", async () => {
    const redirects = (await nextConfig.redirects?.()) ?? [];
    const find = (source: string) => redirects.filter((entry) => entry.source === source);
    for (const [source, destination] of [
      ["/players/:id", "/nfl/players/:id"],
      ["/teams", "/nfl/teams"],
      ["/teams/:id", "/nfl/teams/:id"],
      ["/games", "/nfl/games"],
      ["/games/:id", "/nfl/games/:id"],
    ])
      expect(find(source)).toEqual([{ source, destination, permanent: true }]);
    const college = find("/college/search");
    expect(college.at(-1)).toEqual({
      source: "/college/search",
      destination: "/college/players",
      permanent: true,
    });
    expect(college[0]).toMatchObject({
      destination: "/college/players?q=:query",
      permanent: true,
      has: [{ type: "query", key: "query" }],
    });
    for (const entry of redirects) expect("statusCode" in entry).toBe(false);
  });

  test("the old route files are gone and the new ones exist", () => {
    for (const old of [
      "players/[id]",
      "teams",
      "teams/[id]",
      "games",
      "games/[id]",
      "college/search",
    ])
      expect(existsSync(new URL(`src/app/${old}/page.tsx`, root).pathname)).toBe(false);
    for (const page of [
      "",
      "/nfl",
      "/nfl/leaders",
      "/college/players",
      "/college/teams",
      "/college/games",
      "/college/games/[id]",
    ])
      expect(existsSync(pageFor(page || "/"))).toBe(true);
  });
});
