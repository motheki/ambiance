import { expect, test } from "vite-plus/test";
import { footballId, isFootballId } from "../../src/lib/football/ids";

test("public profiles support native NFLverse and legacy identifiers", () => {
  for (const id of [
    "00-0033873",
    "0s-0001234",
    "gsis-it-58115",
    "esb-FLU097161",
    "roster-0123456789abcdef0123",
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
    "gsis-it-0",
    "gsis-it-058115",
    "gsis-it--1",
    "gsis-it-1e5",
    "gsis-it-9999999999999",
    "esb-flu097161",
    "esb-FLU09716",
    "esb-FLU0971610",
    "esb-../123",
    "FLU097161",
    "0S-0001234",
    "0s-000123",
    "0s-00012345",
    "roster-0123456789abcdef012",
    "roster-0123456789abcdef01234",
    "roster-0123456789ABCDEF0123",
    "roster-../../invalid",
  ]) {
    expect(isFootballId(id)).toBe(false);
    expect(() => footballId(id)).toThrow();
  }
});
