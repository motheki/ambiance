import { expect, test } from "vitest";
import {
  createPlayerBloom,
  parsePlayerBloom,
  PLAYER_BLOOM_BITS,
  PLAYER_BLOOM_HASHES,
} from "./player_bloom";

const id = (i: number) => `00-${String(i).padStart(7, "0")}`;

test("b1 format is fixed, bounded, order-independent and duplicate-independent", () => {
  expect(PLAYER_BLOOM_BITS).toBe(32_768);
  expect(PLAYER_BLOOM_HASHES).toBe(4);
  const encoded = createPlayerBloom([id(1)]);
  expect(encoded.length).toBe(5465);
  expect(encoded.startsWith("b1:")).toBe(true);
  // Golden vector pins hashing, bit numbering, alphabet and padding; changing
  // these without a new tag would silently create false negatives on old roots.
  expect(
    [...encoded.slice(3)].flatMap((c, i) => (c === "A" ? [] : [[i, c]])),
  ).toEqual([
    [874, "C"],
    [2590, "E"],
    [4306, "I"],
    [4619, "E"],
  ]);
  const ids = [
    id(1),
    id(2),
    "roster-abc",
    "stats-def",
    "é😀",
    "",
    "\ud800",
    "\udc00",
  ];
  const text = createPlayerBloom(ids);
  expect(createPlayerBloom([...ids].reverse().concat(ids))).toBe(text);
  const contains = parsePlayerBloom(text);
  for (const value of ids) expect(contains(value)).toBe(true);
  expect(parsePlayerBloom(createPlayerBloom([]))(id(1))).toBe(false);
});

test("3000 IDs have no false negatives and roughly one-percent false positives", () => {
  const ids = Array.from({ length: 3000 }, (_, i) => id(i));
  const contains = parsePlayerBloom(createPlayerBloom(ids));
  for (const value of ids) expect(contains(value)).toBe(true);
  let falsePositives = 0;
  for (let i = 3000; i < 53_000; i++) if (contains(id(i))) falsePositives++;
  // This deterministic corpus is a distribution regression, not a universal FPR
  // guarantee. Saturated filters still cannot lose members, only skip fewer reads.
  expect(falsePositives).toBeGreaterThan(250);
  expect(falsePositives).toBeLessThan(1000);
  const saturated = parsePlayerBloom("b1:" + "_".repeat(5461) + "D");
  expect(saturated("arbitrary")).toBe(true);
});

test("malformed/unknown filters fail closed before any membership answer", () => {
  const empty = createPlayerBloom([]);
  for (const value of [
    "",
    empty.slice(1),
    empty + "A",
    "b2:" + empty.slice(3),
    empty.slice(0, -1) + "=",
    empty.slice(0, -1) + "E",
    empty.slice(0, 2000) + "!" + empty.slice(2001),
    null,
    undefined,
    new Uint8Array(4096),
  ])
    expect(() => parsePlayerBloom(value as string)).toThrow(
      "INVALID_PLAYER_BLOOM",
    );
});
