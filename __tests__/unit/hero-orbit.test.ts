import { describe, expect, test } from "bun:test";
import {
  buildDecks,
  leaderItems,
  shortName,
  type LeaderInput,
} from "../../src/components/hero/deck";
import {
  BALL_HALF_LENGTH,
  ORBIT_SEATS,
  ballRadius,
  chapterOf,
  lapsBehind,
  layoutIn,
  orbitPose,
  scrollProgress,
  stripesFor,
} from "../../src/components/hero/orbit";

describe("football outline", () => {
  test("is widest at the middle, closed at the tips and the same both ways", () => {
    expect(ballRadius(0)).toBeCloseTo(1, 6);
    expect(ballRadius(BALL_HALF_LENGTH)).toBe(0);
    expect(ballRadius(-BALL_HALF_LENGTH)).toBe(0);
    expect(ballRadius(2)).toBe(0);
    for (let y = 0; y < BALL_HALF_LENGTH; y += 0.1) {
      expect(ballRadius(-y)).toBeCloseTo(ballRadius(y), 9);
      expect(ballRadius(y + 0.05)).toBeLessThan(ballRadius(y));
    }
  });
});

describe("ring", () => {
  const ring = { rx: 300, ry: 30, incline: 0.3, roll: 0, drop: 20, perspective: 2000 };
  const seat = { reach: 1, lift: 0, bob: [1, 0] as [number, number] };
  test("a card in front is nearer, larger and lower than the same card behind", () => {
    const front = orbitPose(seat, Math.PI / 2, ring);
    const back = orbitPose(seat, Math.PI * 1.5, ring);
    expect(front.z).toBeGreaterThan(0);
    expect(back.z).toBeLessThan(0);
    expect(front.scale).toBeGreaterThan(1);
    expect(back.scale).toBeLessThan(1);
    expect(front.y).toBeGreaterThan(ring.drop);
    expect(back.y).toBeLessThan(ring.drop);
    expect(front.x).toBeCloseTo(0, 6);
  });
  test("a card beside the ball is at the ball's depth, a ring's width away", () => {
    const right = orbitPose(seat, 0, ring);
    expect(right.x).toBeCloseTo(300, 6);
    expect(right.z).toBeCloseTo(0, 6);
    expect(right.scale).toBeCloseTo(1, 6);
  });
  test("a lap is counted each time a seat rounds the far point, in either direction", () => {
    const far = Math.PI * 1.5;
    expect(lapsBehind(far + 0.01) - lapsBehind(far - 0.01)).toBe(1);
    expect(lapsBehind(far + Math.PI * 2 + 0.01) - lapsBehind(far + 0.01)).toBe(1);
    expect(lapsBehind(far + 3)).toBe(lapsBehind(far + 0.01));
  });
  test("neighbouring seats sit on opposite sides of the ball's height", () => {
    for (let index = 1; index < ORBIT_SEATS.length; index++)
      expect(Math.sign(ORBIT_SEATS[index].lift)).toBe(-Math.sign(ORBIT_SEATS[index - 1].lift));
  });
});

describe("layout in a slot", () => {
  for (const [name, slot] of [
    ["wide", { left: 80, top: 130, width: 1260, height: 520 }],
    ["column", { left: 820, top: 24, width: 600, height: 770 }],
    ["phone", { left: 16, top: 96, width: 358, height: 360 }],
  ] as const)
    test(`${name}: the ball and its ring stay inside, and the far side passes behind the ball`, () => {
      const layout = layoutIn(slot);
      const ring = { ...layout, roll: 0, perspective: layout.rx * 4 + 900 };
      expect(layout.length).toBeLessThanOrEqual(slot.width * 0.44 + 1e-9);
      expect(layout.x).toBe(slot.left + slot.width / 2);
      // The top of the ball, and the foot of the lowest card in front, are within the slot.
      expect(layout.y - 0.45 * layout.length).toBeGreaterThanOrEqual(slot.top);
      for (const seat of ORBIT_SEATS) {
        const front = orbitPose(seat, Math.PI / 2, ring);
        const back = orbitPose(seat, Math.PI * 1.5, ring);
        expect(layout.y + front.y + 46 * layout.cardScale * front.scale).toBeLessThanOrEqual(
          slot.top + slot.height,
        );
        // Behind: over the ball, which hides it. In front: its centre is below the ball.
        expect(Math.abs(back.y)).toBeLessThan(0.4 * layout.length);
        expect(front.y).toBeGreaterThan(0.33 * layout.length);
      }
    });
});

describe("chapters", () => {
  test("the page opens on both leagues, then the NFL, then college", () => {
    expect(chapterOf({ nfl: 0, college: 0 })).toBe("all");
    expect(chapterOf({ nfl: 0.6, college: 0 })).toBe("nfl");
    expect(chapterOf({ nfl: 1, college: 0.6 })).toBe("college");
  });
  test("only the professional ball is plain", () => {
    expect(stripesFor("all")).toBe(1);
    expect(stripesFor("nfl")).toBe(0);
    expect(stripesFor("college")).toBe(1);
  });
  test("a pinned stage follows the league panels as they arrive", () => {
    const at = (scrollY: number) =>
      scrollProgress({
        pinned: true,
        stageTop: 60,
        stageHeight: 800,
        nflTop: 700 - scrollY,
        collegeTop: 1300 - scrollY,
        scrollY,
      });
    expect(at(0)).toEqual({ nfl: 0, college: 0 });
    // The NFL panel a third of the way up the stage: the ball has arrived beside it.
    expect(at(400).nfl).toBe(1);
    expect(at(200).nfl).toBeCloseTo(0.5, 6);
    expect(at(400).college).toBe(0);
    // The college panel has climbed from the foot of the stage to two fifths of the way down.
    expect(at(760).college).toBeCloseTo(0.5, 6);
    expect(at(920).college).toBe(1);
  });
  test("a stage that scrolls away changes chapter as it leaves", () => {
    const at = (scrollY: number) =>
      scrollProgress({
        pinned: false,
        stageTop: 70 - scrollY,
        stageHeight: 400,
        nflTop: 480 - scrollY,
        collegeTop: 1200 - scrollY,
        scrollY,
      });
    expect(chapterOf(at(0))).toBe("all");
    expect(chapterOf(at(120))).toBe("nfl");
    expect(chapterOf(at(260))).toBe("college");
  });
  test("without the panels the stage keeps its opening", () => {
    const progress = scrollProgress({
      pinned: true,
      stageTop: 60,
      stageHeight: 800,
      nflTop: null,
      collegeTop: null,
      scrollY: 900,
    });
    expect(progress).toEqual({ nfl: 0, college: 0 });
  });
});

describe("cards", () => {
  const row = (playerId: string, name: string, value: number, teamId: string | null = "t1") => ({
    playerId,
    name,
    position: "QB",
    team: "SYN",
    teamId,
    value,
  });
  const input: LeaderInput = {
    league: "nfl",
    categories: [
      {
        key: "passingYards",
        label: "Passing yards",
        format: "int",
        rows: [row("p1", "Synthetic One", 4000), row("p2", "Ana Maria St. Two", 3000)],
      },
      { key: "sacks", label: "Sacks", format: "dec1", rows: [row("p3", "Mononym", 11.5, null)] },
      { key: "empty", label: "Empty", format: "int", rows: [] },
    ],
    playerHref: (id) => `/nfl/players/${id}`,
    leadersHref: "/nfl/leaders",
    logo: (teamId) => (teamId ? `https://a.espncdn.com/i/teamlogos/nfl/500/${teamId}.png` : null),
    headshots: new Map([["p1", "https://a.espncdn.com/i/headshots/nfl/players/full/1.png"]]),
  };
  test("each statistic with rows gives a player card and a chart, alternating", () => {
    const items = leaderItems(input);
    expect(items.map((item) => item.kind)).toEqual(["player", "chart", "player", "chart"]);
    expect(items.map((item) => item.key)).toEqual([
      "nfl:player:passingYards",
      "nfl:chart:sacks",
      "nfl:player:sacks",
      "nfl:chart:passingYards",
    ]);
  });
  test("a player card shows a portrait when there is one, else the team's logo, else nothing", () => {
    const [first, , third] = leaderItems(input);
    expect(first).toMatchObject({
      kind: "player",
      href: "/nfl/players/p1",
      imageKind: "headshot",
      detail: "QB · SYN",
      stat: "Passing yards",
      value: "4,000",
    });
    expect(third).toMatchObject({ imageKind: "logo", image: null, value: "11.5" });
    const [plain] = leaderItems({ ...input, headshots: undefined });
    expect(plain).toMatchObject({ imageKind: "logo" });
    expect((plain as { image: string }).image).toContain("/teamlogos/nfl/500/t1.png");
  });
  test("a chart's bars are shares of its leader, named by surname", () => {
    const chart = leaderItems(input).find((item) => item.key === "nfl:chart:passingYards");
    expect(chart).toMatchObject({
      href: "/nfl/leaders",
      title: "Passing yards",
      bars: [
        { name: "One", value: "4,000", share: 1 },
        { name: "Maria St. Two", value: "3,000", share: 0.75 },
      ],
    });
    expect(shortName("Mononym")).toBe("Mononym");
    expect(shortName("  Amon-Ra St. Brown ")).toBe("St. Brown");
  });
  test("the opening interleaves the leagues, and a league without data borrows the mix", () => {
    const nfl = leaderItems(input);
    const college = leaderItems({ ...input, league: "college" }).slice(0, 2);
    const decks = buildDecks(nfl, college);
    expect(decks.all.map((item) => item.league)).toEqual([
      "nfl",
      "college",
      "nfl",
      "college",
      "nfl",
      "nfl",
    ]);
    expect(decks.nfl).toBe(nfl);
    expect(buildDecks(nfl, []).college).toEqual(nfl);
    expect(buildDecks([], []).all).toEqual([]);
  });
});
