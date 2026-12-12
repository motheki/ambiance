import { describe, expect, test } from "vite-plus/test";
import {
  currentMarkApplies,
  currentTeamId,
  earlyClubsIn,
  franchiseId,
  teamAbbreviationFor,
  teamIdFor,
  teamNameIn,
} from "../../src/lib/football/franchises";
import { footballTeamId } from "../../src/lib/football/ids";

// Every team code in the roster files before 1970, with the seasons it appears
// in, read from the published seasons on 2026-12-02.
const ROSTER_CODES: Record<string, [number, number][]> = {
  AKR: [[1920, 1926]],
  ATL: [[1966, 1969]],
  BAL: [
    [1947, 1950],
    [1953, 1969],
  ],
  BOS: [
    [1929, 1929],
    [1932, 1936],
    [1944, 1948],
    [1960, 1969],
  ],
  BRK: [
    [1926, 1926],
    [1930, 1944],
    [1946, 1948],
  ],
  BUF: [
    [1920, 1927],
    [1929, 1929],
    [1946, 1949],
    [1960, 1969],
  ],
  "C-P": [[1944, 1944]],
  CAN: [
    [1920, 1923],
    [1925, 1926],
  ],
  CHB: [[1922, 1959]],
  CHC: [
    [1920, 1943],
    [1945, 1959],
  ],
  CHH: [[1949, 1949]],
  CHI: [[1960, 1969]],
  CHR: [
    [1946, 1948],
    [1960, 1960],
  ],
  CHS: [[1921, 1921]],
  CHT: [[1920, 1920]],
  CIN: [
    [1921, 1921],
    [1933, 1934],
    [1968, 1969],
  ],
  CLE: [
    [1920, 1921],
    [1923, 1925],
    [1927, 1927],
    [1931, 1931],
    [1937, 1942],
    [1944, 1969],
  ],
  COL: [[1920, 1926]],
  COW: [[1960, 1962]],
  DAL: [
    [1952, 1952],
    [1963, 1969],
  ],
  DAY: [[1920, 1929]],
  DEC: [[1920, 1920]],
  DEN: [[1960, 1969]],
  DET: [
    [1920, 1921],
    [1925, 1926],
    [1928, 1928],
    [1934, 1969],
  ],
  DON: [[1946, 1949]],
  DUL: [[1923, 1927]],
  ECG: [[1921, 1922]],
  FYJ: [[1924, 1931]],
  GB: [[1921, 1969]],
  HAM: [[1920, 1926]],
  HAR: [[1926, 1926]],
  HOU: [[1960, 1969]],
  KC: [
    [1924, 1926],
    [1963, 1969],
  ],
  KEN: [[1924, 1924]],
  LA: [
    [1926, 1926],
    [1950, 1959],
    [1961, 1969],
  ],
  LOU: [
    [1921, 1923],
    [1926, 1926],
  ],
  MIA: [
    [1946, 1946],
    [1966, 1969],
  ],
  MIL: [[1922, 1926]],
  MIN: [
    [1921, 1924],
    [1929, 1930],
    [1961, 1969],
  ],
  MUN: [[1920, 1921]],
  NEW: [[1930, 1930]],
  NO: [[1967, 1969]],
  NY: [
    [1921, 1921],
    [1925, 1926],
    [1929, 1945],
    [1952, 1959],
  ],
  NYB: [[1949, 1949]],
  NYG: [
    [1927, 1928],
    [1946, 1951],
    [1960, 1969],
  ],
  NYJ: [[1963, 1969]],
  NYT: [[1960, 1962]],
  NYY: [
    [1927, 1928],
    [1946, 1951],
  ],
  OAK: [[1960, 1969]],
  OOR: [[1922, 1923]],
  ORG: [[1929, 1929]],
  "P-P": [[1943, 1943]],
  PHI: [
    [1933, 1942],
    [1944, 1969],
  ],
  PIT: [
    [1933, 1942],
    [1945, 1969],
  ],
  POR: [[1930, 1933]],
  POT: [[1925, 1928]],
  PRO: [[1925, 1931]],
  RAC: [
    [1922, 1924],
    [1926, 1926],
  ],
  RAM: [
    [1946, 1949],
    [1960, 1960],
  ],
  RI: [[1920, 1925]],
  ROC: [[1920, 1925]],
  SD: [[1961, 1969]],
  SF: [[1946, 1969]],
  SI: [[1929, 1932]],
  STL: [
    [1923, 1923],
    [1934, 1934],
    [1960, 1969],
  ],
  TEX: [[1960, 1962]],
  TOL: [[1922, 1923]],
  TON: [[1921, 1921]],
  WAS: [
    [1921, 1921],
    [1937, 1969],
  ],
};

describe("team registry", () => {
  test("names exactly the clubs of every season before the franchise era", () => {
    for (let season = 1920; season < 1970; season++) {
      const expected = Object.entries(ROSTER_CODES)
        .filter(([, spans]) => spans.some(([from, to]) => season >= from && season <= to))
        .map(([code]) => code)
        .sort();
      const clubs = earlyClubsIn(season);
      expect([season, clubs.map(([, code]) => code).sort()]).toEqual([season, expected]);
      // One club per id and per code: no season merges two clubs or splits one.
      expect(new Set(clubs.map(([id]) => id)).size).toBe(clubs.length);
      for (const [id, code, name] of clubs) {
        expect(teamIdFor(code, season)).toBe(id);
        expect(teamNameIn(id, season)).toBe(name);
        expect(id).toMatch(/^(?:\d{1,2}|historical-[A-Z0-9-]{1,8})$/);
      }
    }
  });

  test("a code means the club that carried it that season", () => {
    const cases: [string, number, string, string][] = [
      ["DEC", 1920, "3", "Decatur Staleys"],
      ["CHB", 1940, "3", "Chicago Bears"],
      ["GB", 1921, "9", "Green Bay Packers"],
      ["POR", 1932, "8", "Portsmouth Spartans"],
      ["BOS", 1929, "historical-POT", "Boston Bulldogs"],
      ["BOS", 1936, "28", "Boston Redskins"],
      ["BOS", 1945, "historical-BOS-44", "Boston Yanks"],
      ["BOS", 1965, "17", "Boston Patriots"],
      ["CLE", 1945, "14", "Cleveland Rams"],
      ["CLE", 1946, "5", "Cleveland Browns"],
      ["RAM", 1946, "14", "Los Angeles Rams"],
      ["CHR", 1947, "historical-CHR", "Chicago Rockets"],
      ["CHR", 1960, "24", "Los Angeles Chargers"],
      ["BAL", 1950, "historical-BAL-47", "Baltimore Colts"],
      ["BAL", 1958, "11", "Baltimore Colts"],
      ["CHC", 1947, "22", "Chicago Cardinals"],
      ["STL", 1934, "historical-STL-34", "St. Louis Gunners"],
      ["STL", 1964, "22", "St. Louis Cardinals"],
      ["TEX", 1962, "12", "Dallas Texans"],
      ["DAL", 1952, "historical-DAL-52", "Dallas Texans"],
      ["P-P", 1943, "historical-P-P", "Phil-Pitt Steagles"],
    ];
    for (const [code, season, id, name] of cases) {
      expect([code, season, teamIdFor(code, season)]).toEqual([code, season, id]);
      expect(teamNameIn(id, season)).toBe(name);
    }
    // The merged wartime clubs are neither parent's season.
    expect(teamIdFor("PHI", 1943)).toBeNull();
    expect(teamIdFor("CHC", 1944)).toBeNull();
    // A code no club carried that season is not guessed.
    expect(teamIdFor("SEA", 1950)).toBeNull();
    expect(teamIdFor("XYZ", 2010)).toBeNull();
  });

  test("the league's club codes are the same franchises as the release codes", () => {
    for (const [club, release, id] of [
      ["ARZ", "ARI", "22"],
      ["BLT", "BAL", "33"],
      ["CLV", "CLE", "5"],
      ["HST", "HOU", "34"],
      ["SL", "STL", "14"],
    ]) {
      expect(teamIdFor(club, 2010)).toBe(id);
      expect(teamIdFor(release, 2010)).toBe(id);
      expect(currentTeamId(club)).toBe(id);
      expect(footballTeamId(club)).toBe(id);
      // A link minted while the code was a team of its own still lands.
      expect(footballTeamId(`historical-${club}`)).toBe(id);
      expect(teamAbbreviationFor(club, 2010)).toBe(teamAbbreviationFor(release, 2010));
    }
    expect(teamAbbreviationFor("SL", 2010)).toBe("LA");
    expect(teamAbbreviationFor("ARZ", 2004)).toBe("ARI");
    expect(teamAbbreviationFor("AKR", 1922)).toBe("AKR");
    expect(teamAbbreviationFor("CHC", 1947)).toBe("ARI");
  });

  test("the franchise era still reads its own season's codes", () => {
    expect(teamIdFor("HOU", 1985)).toBe(franchiseId("HOU", 1985));
    expect(teamIdFor("HOU", 1985)).toBe("10");
    expect(teamIdFor("HOU", 2005)).toBe("34");
    expect(teamIdFor("BAL", 1975)).toBe("11");
    expect(teamIdFor("BAL", 2000)).toBe("33");
    // The season's own record names a franchise-era club, not the registry.
    expect(teamNameIn("10", 1985)).toBeNull();
  });

  test("a since-renamed club keeps the name it played under", () => {
    expect(teamNameIn("28", 2005)).toBe("Washington Redskins");
    expect(teamNameIn("28", 2021)).toBe("Washington Football Team");
    expect(teamNameIn("28", 2022)).toBeNull();
    expect(teamNameIn("14", 2015)).toBe("St. Louis Rams");
    expect(teamNameIn("14", 2016)).toBeNull();
    expect(teamNameIn("13", 2019)).toBe("Oakland Raiders");
    expect(teamNameIn("24", 2016)).toBe("San Diego Chargers");
    expect(teamNameIn("9", 2010)).toBeNull();
  });

  test("today's mark is withheld from the Oilers and the Redskins through 1998", () => {
    expect(currentMarkApplies("10", 1965)).toBe(false);
    expect(currentMarkApplies("28", 1998)).toBe(false);
    expect(currentMarkApplies("28", 1999)).toBe(true);
    expect(currentMarkApplies("9", 1930)).toBe(true);
  });
});
