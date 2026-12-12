import { expect, test } from "vite-plus/test";
import { packJson, unpackJson } from "../../convex/pack";

test("a packed value reads back exactly, in a fraction of its size", () => {
  const players = Array.from({ length: 60 }, (_, i) => ({
    playerId: String(4_000_000 + i),
    name: `Player ${i} Ünïcode`,
    position: i % 3 ? "WR" : null,
    linked: i % 2 === 0,
    stats: { receiving: { rec: i, yds: i * 11, td: i % 4, long: null } },
  }));
  const value = {
    home: { teamId: "1", totals: null, players },
    away: { teamId: "2" },
  };
  const packed = packJson(value);
  expect(packed).toBeInstanceOf(ArrayBuffer);
  expect(unpackJson(packed)).toEqual(value);
  expect(packed.byteLength).toBeLessThan(JSON.stringify(value).length / 4);
});

test("bytes that are not a packed value are refused", () => {
  expect(() => unpackJson(new Uint8Array([1, 2, 3, 4]).buffer)).toThrow();
});
