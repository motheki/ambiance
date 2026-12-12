import { expect, test } from "vite-plus/test";
import { sourceRecord } from "../../../convex/sdv/client";
import { SEASON_ASSETS, sourceOf } from "../../../convex/cfb/ingest";
import { MODEL_VERSION } from "../../../convex/cfb/model";

const record = (files = SEASON_ASSETS) => {
  const made = sourceRecord();
  for (let i = files - 1; i >= 0; i--)
    made.assets.set(`https://github.com/o/r/releases/download/t/${i}.parquet`, `"etag-${i}"`);
  made.otherHosts.add("cdn.espn.com");
  return made;
};

test("a complete acquisition yields a comparable source in a stable order", () => {
  const source = sourceOf(record(), null)!;
  expect(source.model).toBe(MODEL_VERSION);
  expect(source.assets.map((asset) => asset.url.at(-9))).toEqual(["0", "1", "2", "3", "4", "5"]);
  expect(source.poll).toMatch(/^[a-f0-9]{64}$/);
  // The poll has no validator: its content is part of the source.
  const ranked = sourceOf(record(), {
    name: "AP Top 25",
    label: "Week 2",
    final: false,
    ranks: [],
  });
  expect(ranked!.poll).not.toBe(source.poll);
  expect(sourceOf(record(), null)).toEqual(source);
});

test("an acquisition that cannot be compared later yields no source", () => {
  // A file is missing, so a change to it would go unseen.
  expect(sourceOf(record(SEASON_ASSETS - 1), null)).toBeNull();
  const weak = record();
  weak.assets.set([...weak.assets.keys()][0], null);
  expect(sourceOf(weak, null)).toBeNull();
  // It read a source the check does not read again.
  const other = record();
  other.otherHosts.add("site.api.espn.com");
  expect(sourceOf(other, null)).toBeNull();
  // A recent game is still waiting for its box score file: whether or not its
  // summary answered, tomorrow's check must download and ask again.
  expect(sourceOf(record(), null, 1)).toBeNull();
  expect(sourceOf(record(), null, 0)).not.toBeNull();
});
