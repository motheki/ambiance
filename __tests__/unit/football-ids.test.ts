import { expect, test } from "bun:test";
import { footballId, isFootballId } from "../../src/lib/football/ids";

test("public profiles support native NFLverse and legacy identifiers", () => {
  for (const id of [
    "00-0033873",
    "1999_01_MIN_ATL",
    "2025_18_LA_SF",
    "espn-3139477",
    "12",
  ]) {
    expect(footballId(id)).toBe(id);
  }
});

test("profile identifiers reject paths, SQL and unbounded input", () => {
  for (const id of [
    "",
    "../1",
    "00-0033873?season=2025",
    "1' OR 1=1",
    "x".repeat(100),
    "2025_01_foo_BAR",
  ]) {
    expect(isFootballId(id)).toBe(false);
    expect(() => footballId(id)).toThrow();
  }
});
