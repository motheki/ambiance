import { describe, expect, test } from "bun:test";
import {
  CURRENT_CACHE,
  HISTORICAL_CACHE,
  currentFootballSeason,
  footballCachePolicy,
  footballCacheTags,
  revalidationTags,
} from "../../src/lib/football/cache-policy";
import {
  missingAs,
  requireFootballResult,
} from "../../src/lib/football/cache-result";
import { normalizeQuestionInput } from "../../src/lib/football/question-input";

describe("season-aware cache policy", () => {
  test("current season and latest selectors refresh in 5–15 minutes; history in 1–7 days", () => {
    const now = new Date("2026-11-01T00:00:00Z");
    expect(footballCachePolicy(2026, now)).toEqual(CURRENT_CACHE);
    expect(footballCachePolicy(undefined, now)).toEqual(CURRENT_CACHE);
    expect(footballCachePolicy(2025, now)).toEqual(HISTORICAL_CACHE);
    expect(HISTORICAL_CACHE).toMatchObject({
      revalidate: 86400,
      expire: 604800,
    });
    expect(currentFootballSeason(new Date("2026-02-10T00:00:00Z"))).toBe(2025);
    expect(footballCachePolicy(2025, new Date("2026-02-10T00:00:00Z"))).toEqual(
      CURRENT_CACHE,
    );
    expect(() => footballCachePolicy(1919)).toThrow();
  });
  test("normal season invalidation does not expire unrelated season entries", () => {
    const tags = revalidationTags(new URLSearchParams("season=2025"));
    expect(tags).toEqual([
      "football:season:2025",
      "football:latest",
      "football:catalog",
      "football:cross-season",
    ]);
    expect(footballCacheTags(2024).some((tag) => tags.includes(tag))).toBe(
      false,
    );
    expect(footballCacheTags(2025).some((tag) => tags.includes(tag))).toBe(
      true,
    );
    expect(revalidationTags(new URLSearchParams())).not.toContain("football");
    expect(revalidationTags(new URLSearchParams("all=true"))).toEqual([
      "football",
    ]);
    for (const query of [
      "season=1919",
      "season=9999",
      "season=2025&season=2026",
      "season=2025.0",
      "tag=football",
      "all=false",
      "all=true&season=2025",
      "season=",
    ])
      expect(() => revalidationTags(new URLSearchParams(query))).toThrow();
  });
  test("missing reads reject inside cache and restore DTOs outside even after production redaction", async () => {
    expect(() => requireFootballResult(null)).toThrow();
    expect(requireFootballResult(0)).toBe(0);
    const error = Object.assign(new Error("redacted"), {
      digest: "FOOTBALL_MISSING_RESULT",
    });
    expect(await missingAs(Promise.reject(error), null)).toBeNull();
    await expect(
      missingAs(Promise.reject(new Error("backend failed")), null),
    ).rejects.toThrow("backend failed");
  });
});
describe("question keys before cache entry", () => {
  test("normalizes Unicode, accents, casing and whitespace; explicit year overrides default", () => {
    expect(
      normalizeQuestionInput(
        "  PÁTRICK   MAHOMES passing yards in 2024 ",
        2025,
      ),
    ).toEqual(
      normalizeQuestionInput("patrick mahomes passing yards in 2024", 2026),
    );
    expect(
      normalizeQuestionInput("Patrick Mahomes career passing yards", 2025)
        .season,
    ).toBeUndefined();
    expect(
      normalizeQuestionInput("Patrick Mahomes career passing yards", 2025)
        .crossSeason,
    ).toBe(true);
  });
  test("rejects invalid or oversized input before normalization", () => {
    for (const text of [
      "",
      "select * from players",
      " ".repeat(201) + "Patrick Mahomes",
    ])
      expect(() => normalizeQuestionInput(text, 2025)).toThrow();
    expect(() => normalizeQuestionInput("Patrick Mahomes", 9999)).toThrow();
  });
});
