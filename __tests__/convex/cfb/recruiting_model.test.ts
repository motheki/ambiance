import { describe, expect, test } from "vite-plus/test";
import {
  currentClassYear,
  isClassYear,
  modelProspects,
  modelTeams,
  orgIndex,
  schoolKey,
  slugMatcher,
  teamMatcher,
} from "../../../convex/cfb/recruiting_model";

const match = teamMatcher([
  { teamId: "2390", name: "Miami", abbreviation: "MIA" },
  { teamId: "193", name: "Miami (OH)", abbreviation: "M-OH" },
  { teamId: "221", name: "Pittsburgh", abbreviation: "PITT" },
  { teamId: "87", name: "Notre Dame", abbreviation: "ND" },
  { teamId: "1", name: "Twin", abbreviation: "TW1" },
  { teamId: "2", name: "Twin", abbreviation: "TW2" },
]);

describe("school matching", () => {
  test("names compare without case, accents or punctuation", () => {
    expect(schoolKey("San José State")).toBe(schoolKey("San Jose St."));
    expect(schoolKey("Texas A&M")).toBe(schoolKey("TEXAS A & M"));
  });
  test("the school is the full name without the mascot", () => {
    expect(
      match({
        fullName: "Miami Hurricanes",
        name: "Miami Hurricanes",
        mascot: "Hurricanes",
      }),
    ).toEqual({ name: "Miami", teamId: "2390" });
    expect(match({ fullName: "Miami (OH) RedHawks", mascot: "RedHawks" })).toEqual({
      name: "Miami (OH)",
      teamId: "193",
    });
    expect(match({ name: "Pitt", fullName: "Pitt Panthers", mascot: "Panthers" })).toEqual({
      name: "Pitt",
      teamId: "221",
    });
  });
  test("ambiguous names fall back to the abbreviation, else stay unlinked", () => {
    expect(match({ name: "Twin", abbreviation: "TW2" })?.teamId).toBe("2");
    expect(match({ name: "Twin" })?.teamId).toBeNull();
    expect(match({ name: "Nowhere State" })).toEqual({
      name: "Nowhere State",
      teamId: null,
    });
    expect(match(null)).toBeNull();
  });
});

test("team rankings keep On3's numbers and rank order", () => {
  const teams = modelTeams(
    {
      list: [
        {
          overallRank: 2,
          organization: {
            name: "Miami",
            fullName: "Miami Hurricanes",
            mascot: "Hurricanes",
          },
          commits: 33,
          fiveStars: 2,
          fourStars: 20,
          threeStars: 11,
          appliedAverageRating: 90.123,
          appliedTotalRating: 90.3,
        },
        {
          overallRank: 1,
          organization: {
            name: "Notre Dame",
            fullName: "Notre Dame Fighting Irish",
          },
          commits: 30,
        },
      ],
    },
    match,
  );
  expect(teams.map((t) => [t.rank, t.name, t.teamId])).toEqual([
    [1, "Notre Dame", "87"],
    [2, "Miami", "2390"],
  ]);
  expect(teams[1]).toMatchObject({
    averageRating: 90.12,
    score: 90.3,
    fiveStars: 2,
  });
  expect(teams[0]).toMatchObject({ fiveStars: null, score: null });
});

test("prospects carry status and commitment; duplicates across pages collapse", () => {
  const row = (key: number, rank: number, status: Record<string, boolean>, team?: object) => ({
    consensusOverallRank: rank,
    positionAbbreviation: "OT",
    collegeTeam: team ?? null,
    person: {
      key,
      name: `Player ${key}`,
      homeTownName: "(Nixa, MO)",
      highSchoolName: "Nixa",
      formattedHeight: "6-7",
      weight: 325,
      rating: { consensusStars: 5, consensusRating: 99.0962 },
      status,
    },
  });
  const prospects = modelProspects(
    [
      {
        list: [
          row(2, 2, {}),
          row(1, 1, { isCommitted: true, isSigned: true }, { name: "Pittsburgh" }),
        ],
      },
      { list: [row(1, 1, { isEnrolled: true })] },
    ],
    match,
  );
  expect(prospects).toHaveLength(2);
  expect(prospects[0]).toMatchObject({
    rank: 1,
    hometown: "Nixa, MO",
    status: "signed",
    stars: 5,
    rating: 99.1,
    commit: { name: "Pittsburgh", teamId: "221" },
  });
  expect(prospects[1]).toMatchObject({ status: "uncommitted", commit: null });
});

test("class years roll over after signing day", () => {
  expect(currentClassYear(new Date("2026-11-25T00:00:00Z"))).toBe(2027);
  expect(currentClassYear(new Date("2027-02-04T00:00:00Z"))).toBe(2027);
  expect(currentClassYear(new Date("2027-03-01T00:00:00Z"))).toBe(2028);
  const now = new Date("2026-11-25T00:00:00Z");
  expect(isClassYear(2028, now)).toBe(true);
  expect(isClassYear(2029, now)).toBe(false);
  expect(isClassYear(2019, now)).toBe(false);
});

test("a commitment named only by On3 key or slug still resolves", () => {
  const refs = [
    { teamId: "194", name: "Ohio State", abbreviation: "OSU" },
    { teamId: "2390", name: "Miami", abbreviation: "MIA" },
    { teamId: "193", name: "Miami (OH)", abbreviation: "M-OH" },
    { teamId: "245", name: "Texas A&M", abbreviation: "TA&M" },
  ];
  const slug = slugMatcher(refs);
  expect(slug("miami-oh-redhawks")?.teamId).toBe("193");
  expect(slug("miami-hurricanes")?.teamId).toBe("2390");
  expect(slug("texas-am-aggies")?.teamId).toBe("245");
  expect(slug("miami")).toBeNull();
  const orgs = orgIndex(
    {
      list: [
        {
          organization: {
            key: 9533,
            name: "Ohio State",
            fullName: "Ohio State Buckeyes",
          },
        },
      ],
    },
    teamMatcher(refs),
  );
  const person = (status: object) => ({
    list: [{ consensusOverallRank: 1, person: { key: 1, name: "A", status } }],
  });
  const viaKey = modelProspects(
    [person({ isCommitted: true, committedOrganizationKey: 9533 })],
    teamMatcher(refs),
    orgs,
    slug,
  );
  expect(viaKey[0].commit).toEqual({ name: "Ohio State", teamId: "194" });
  const viaSlug = modelProspects(
    [
      person({
        isCommitted: true,
        committedOrganizationSlug: "miami-hurricanes",
      }),
    ],
    teamMatcher(refs),
    orgs,
    slug,
  );
  expect(viaSlug[0].commit).toEqual({ name: "Miami", teamId: "2390" });
});
