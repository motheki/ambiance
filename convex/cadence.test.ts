/// <reference types="vite/client" />
import { afterEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { internal } from "./_generated/api";
import {
  cfbDue,
  COLLEGE_HOUR,
  LIVE_WINDOW_MS,
  nflDue,
  nflInSeason,
  nflLive,
  NFL_OFFSEASON_HOUR,
  NFL_QUIET_HOURS,
  recruitingDue,
  type SlateGame,
} from "./cadence";

const modules = import.meta.glob([
  "/convex/**/*.ts",
  "/convex/_generated/*.js",
  "!/convex/**/*.test.ts",
]);
const at = (iso: string) => new Date(iso);
const never = async (): Promise<SlateGame[] | null> => {
  throw new Error("the schedule must not be read");
};
const slate = (games: SlateGame[] | null) => async () => games;
/** Every UTC hour of a day on which the check is due. */
const hours = async (day: string, games: SlateGame[] | null = []) => {
  const due: number[] = [];
  for (let hour = 0; hour < 24; hour++)
    if (await nflDue(at(`${day}T${String(hour).padStart(2, "0")}:50:00Z`), slate(games)))
      due.push(hour);
  return due;
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("NFL cadence", () => {
  test("a game is live from kickoff until the window closes, unless its final is stored", () => {
    const kickoff = Date.parse("2026-11-29T18:00:00Z");
    const game = { date: "2026-11-29T18:00:00Z", final: false };
    expect(nflLive([game], kickoff - 1)).toBe(false);
    expect(nflLive([game], kickoff)).toBe(true);
    expect(nflLive([game], kickoff + LIVE_WINDOW_MS - 1)).toBe(true);
    expect(nflLive([game], kickoff + LIVE_WINDOW_MS)).toBe(false);
    expect(nflLive([{ ...game, final: true }], kickoff + 1)).toBe(false);
  });

  test("a game with a day but no kickoff time is live through that day's games", () => {
    const game = { date: "2026-11-29", final: false };
    expect(nflLive([game], Date.parse("2026-11-29T15:59:00Z"))).toBe(false);
    expect(nflLive([game], Date.parse("2026-11-29T16:00:00Z"))).toBe(true);
    expect(nflLive([game], Date.parse("2026-11-30T07:59:00Z"))).toBe(true);
    expect(nflLive([game], Date.parse("2026-11-30T08:00:00Z"))).toBe(false);
    expect(nflLive([{ date: "not a date", final: false }], Date.now())).toBe(false);
  });

  test("the season runs from August through the Super Bowl", () => {
    expect(nflInSeason(at("2026-07-31T12:00:00Z"))).toBe(false);
    expect(nflInSeason(at("2026-08-01T12:00:00Z"))).toBe(true);
    expect(nflInSeason(at("2027-02-20T12:00:00Z"))).toBe(true);
    expect(nflInSeason(at("2027-02-21T12:00:00Z"))).toBe(false);
  });

  test("out of season the source is checked once a day, without reading the schedule", async () => {
    const due: number[] = [];
    for (let hour = 0; hour < 24; hour++)
      if (await nflDue(at(`2026-05-12T${String(hour).padStart(2, "0")}:50:00Z`), never))
        due.push(hour);
    expect(due).toEqual([NFL_OFFSEASON_HOUR]);
  });

  test("a quiet in-season day is checked every six hours", async () => {
    expect(await hours("2026-11-25")).toEqual(NFL_QUIET_HOURS);
    for (const hour of NFL_QUIET_HOURS)
      expect(await nflDue(at(`2026-11-25T${String(hour).padStart(2, "0")}:50:00Z`), never)).toBe(
        true,
      );
  });

  test("a game day is checked every hour while games are played", async () => {
    // Sunday: an early and a late kickoff; the late game is watched to 08:20 Monday.
    const sunday = [
      { date: "2026-11-29T18:00:00Z", final: false },
      { date: "2026-11-30T01:20:00Z", final: false },
    ];
    expect(await hours("2026-11-29", sunday)).toEqual([3, 9, 15, 18, 19, 20, 21, 22, 23]);
    expect(await hours("2026-11-30", sunday)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 21]);
    // Once both finals are stored the day is quiet again.
    const stored = sunday.map((game) => ({ ...game, final: true }));
    expect(await hours("2026-11-29", stored)).toEqual(NFL_QUIET_HOURS);
  });

  test("an unknown schedule keeps the hourly check", async () => {
    expect(await hours("2026-11-25", null)).toHaveLength(24);
  });
});

describe("college cadence", () => {
  const dueDays = (due: (now: Date) => boolean, month: string, days: number) =>
    Array.from({ length: days }, (_, i) => i + 1).filter((day) =>
      due(at(`${month}-${String(day).padStart(2, "0")}T${COLLEGE_HOUR}:50:00Z`)),
    );

  test("the season is checked daily from August through January, and only at its hour", () => {
    expect(dueDays(cfbDue, "2026-10", 31)).toHaveLength(31);
    expect(dueDays(cfbDue, "2027-01", 31)).toHaveLength(31);
    expect(dueDays(cfbDue, "2026-08", 31)).toHaveLength(31);
    expect(cfbDue(at("2026-10-10T10:50:00Z"))).toBe(false);
    expect(cfbDue(at("2026-10-10T12:50:00Z"))).toBe(false);
  });

  test("out of season it is checked on Mondays", () => {
    // April 2026: Mondays are the 6th, 13th, 20th and 27th.
    expect(dueDays(cfbDue, "2026-04", 30)).toEqual([6, 13, 20, 27]);
  });

  test("recruiting is daily around the signing periods and twice a week otherwise", () => {
    expect(dueDays(recruitingDue, "2026-12", 31)).toHaveLength(31);
    expect(dueDays(recruitingDue, "2027-02", 28).slice(0, 10)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    // June 2026: Mondays and Thursdays.
    expect(dueDays(recruitingDue, "2026-06", 30)).toEqual([1, 4, 8, 11, 15, 18, 22, 25, 29]);
    expect(recruitingDue(at("2026-12-10T09:50:00Z"))).toBe(false);
  });
});

describe("tick", () => {
  const run = async (now: string, policy: string | undefined, seasons = false) => {
    vi.useFakeTimers();
    vi.setSystemTime(at(now));
    if (policy !== undefined) vi.stubEnv("NFLVERSE_DAILY_POLICY", policy);
    const t = convexTest(schema, modules);
    if (seasons)
      await t.run((ctx) =>
        ctx.db.insert("cfbSeasons", {
          season: 2026,
          active: null,
          checkedAt: 0,
        }),
      );
    const queued = await t.mutation(internal.cadence.tick, {});
    const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    return { queued, scheduled: scheduled.map((job) => job.name).sort() };
  };

  test("an hour with nothing due schedules nothing", async () => {
    // A Wednesday in season, off the quiet hours, no policy and no college hour.
    expect(await run("2026-11-25T13:50:00Z", undefined, true)).toEqual({
      queued: [],
      scheduled: [],
    });
  });

  test("the NFL check is never started without a policy", async () => {
    expect((await run("2026-11-25T09:50:00Z", undefined)).queued).toEqual([]);
    expect((await run("2026-11-25T09:50:00Z", '{"enabled":true}')).queued).toEqual(["nfl"]);
  });

  test("with no published schedule the in-season NFL check stays hourly", async () => {
    expect((await run("2026-11-25T13:50:00Z", '{"enabled":true}')).queued).toEqual(["nfl"]);
  });

  test("the college checks are queued at their hour, the season only once imported", async () => {
    // A Thursday in November: in season, and a recruiting day.
    expect((await run("2026-11-26T11:50:00Z", undefined)).queued).toEqual(["recruiting"]);
    const both = await run("2026-11-26T11:50:00Z", undefined, true);
    expect(both.queued).toEqual(["cfb", "recruiting"]);
    expect(both.scheduled).toEqual(["cfb/ingest:daily", "cfb/recruiting:daily"]);
  });
});
