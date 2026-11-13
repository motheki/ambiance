import { describe, expect, mock, test } from "bun:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isGamePlaysPage } from "../../src/lib/nfl-contracts";
import {
  normalizeGamePlays,
  parseGamePlays,
} from "../../src/lib/football/plays";
import {
  loadGamePlays,
  mergeGamePlays,
} from "../../src/components/game-play-loader";
import { NflGamePlays } from "../../src/components/nfl-game-plays";
import type { GamePlaysPage } from "../../src/lib/nfl-types";

const cursor = btoa(
  JSON.stringify(["snapshot", "2025_01_KC_BUF", 50, "signed"]),
);
const play = {
  id: "1",
  text: "Test <play>",
  period: 1,
  clock: null,
  scoringPlay: true,
};
const page: GamePlaysPage = {
  plays: [play],
  nextCursor: null,
  available: true,
};
const signal = () => new AbortController().signal;

describe("bounded game play contract", () => {
  test("keeps signed cursor opaque and caps pages at 50", () => {
    expect(normalizeGamePlays({ id: "2025_01_KC_BUF", cursor })).toEqual({
      id: "2025_01_KC_BUF",
      cursor,
      limit: 50,
    });
    for (const query of [
      "limit=0",
      "limit=51",
      "limit=1.5",
      "limit=-1",
      "limit=",
      "cursor=",
      "cursor=invalid!",
      "cursor=" + "x".repeat(1004),
      "limit=1&limit=2",
      "cursor=YWJj&cursor=ZGVm",
      "season=2025",
    ])
      expect(() => parseGamePlays("123", new URLSearchParams(query))).toThrow();
    expect(() => normalizeGamePlays({ id: "../../bad" })).toThrow();
    expect(isGamePlaysPage(page)).toBe(true);
    expect(
      isGamePlaysPage({ plays: [], nextCursor: null, available: false }),
    ).toBe(true);
  });
  test("rejects malformed, oversized, duplicate or contradictory DTOs", () => {
    for (const value of [
      null,
      {},
      { ...page, plays: Array(51).fill(play) },
      { ...page, plays: [play, play] },
      { ...page, plays: [{ ...play, period: NaN }] },
      { ...page, plays: [{ ...play, scoringPlay: 1 }] },
      { ...page, available: false },
      { ...page, plays: [], nextCursor: cursor },
      { ...page, nextCursor: "bad!" },
    ])
      expect(isGamePlaysPage(value)).toBe(false);
  });
});
describe("on-demand loading and recovery", () => {
  test("encodes cursor, requests only one bounded page, and merges without duplicates", async () => {
    const fetcher = mock(async () => Response.json(page));
    const result = await loadGamePlays(
      "2025_01_KC_BUF",
      cursor,
      signal(),
      fetcher as unknown as typeof fetch,
    );
    expect(result).toEqual({ page, restarted: false });
    const [url, options] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(new URL(url, "http://localhost").searchParams.get("cursor")).toBe(
      cursor,
    );
    expect(url).toContain("limit=50");
    expect(options.cache).toBe("no-store");
    expect(options.signal).toBeDefined();
    expect(mergeGamePlays([play], page, false)).toEqual([play]);
  });
  test("stale snapshot restarts once and replaces old plays instead of mixing snapshots", async () => {
    const fetcher = mock(async () => Response.json(page));
    fetcher.mockResolvedValueOnce(
      Response.json({ code: "INVALID_OR_STALE_PLAY_CURSOR" }, { status: 400 }),
    );
    const result = await loadGamePlays(
      "123",
      cursor,
      signal(),
      fetcher as unknown as typeof fetch,
    );
    expect(result.restarted).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String((fetcher.mock.calls[1] as unknown[])[0])).not.toContain(
      "cursor=",
    );
    expect(mergeGamePlays([{ ...play, id: "old" }], result.page, true)).toEqual(
      [play],
    );
  });
  test("network failures, malformed pages and unrelated 400s fail without retry loops", async () => {
    for (const response of [
      Response.json({}, { status: 503 }),
      Response.json({ code: "INVALID_ID" }, { status: 400 }),
      Response.json({}),
      Response.json({ ...page, nextCursor: cursor }),
    ]) {
      const fetcher = mock(async () => response);
      await expect(
        loadGamePlays(
          "123",
          cursor,
          signal(),
          fetcher as unknown as typeof fetch,
        ),
      ).rejects.toThrow("More plays could not be loaded");
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
    await expect(
      loadGamePlays(
        "123",
        cursor,
        signal(),
        mock(async () => {
          throw new Error("private backend detail");
        }) as unknown as typeof fetch,
      ),
    ).rejects.toThrow("More plays could not be loaded");
  });
  test("failed stale recovery reports the change; retained detail can disappear safely", async () => {
    const fetcher = mock(async () => Response.json({}, { status: 503 }));
    fetcher.mockResolvedValueOnce(
      Response.json({ code: "INVALID_OR_STALE_PLAY_CURSOR" }, { status: 400 }),
    );
    await expect(
      loadGamePlays(
        "123",
        cursor,
        signal(),
        fetcher as unknown as typeof fetch,
      ),
    ).rejects.toThrow("Game data changed");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      mergeGamePlays(
        [play],
        { plays: [], available: false, nextCursor: null },
        false,
      ),
    ).toEqual([]);
  });
});
describe("honest scoring and accessible play detail", () => {
  test("partial page never implies a full game scoring summary", () => {
    const html = renderToStaticMarkup(
      h(NflGamePlays, {
        id: "123",
        plays: [play],
        playCount: 180,
        nextPlayCursor: cursor,
        playDetailAvailable: true,
      }),
    );
    expect(html).toContain("Scoring plays in loaded plays");
    expect(html).toContain("not the full game scoring summary");
    expect(html).toContain("1 loaded of 180 observed plays");
    expect(html).toContain("Load more plays");
    expect(html).toContain('href="#play-by-play"');
    expect(html).toContain('role="status"');
    expect(html).toContain("Test &lt;play&gt;");
  });
  test("empty first-page scoring is limited to loaded plays", () => {
    const partial = renderToStaticMarkup(
      h(NflGamePlays, {
        id: "123",
        plays: [{ ...play, scoringPlay: false }],
        nextPlayCursor: cursor,
      }),
    );
    expect(partial).toContain("No scoring events in loaded plays");
  });
  test.each([true, undefined])(
    "unavailable snapshot with completed=%s does not imply retention or zero plays",
    (completed) => {
      for (const playCount of [0, 180]) {
        const html = renderToStaticMarkup(
          h(NflGamePlays, {
            id: "123",
            completed,
            plays: [],
            playCount,
            playDetailAvailable: false,
          }),
        );
        expect(html).toContain("Scoring detail unavailable");
        expect(html).toContain(
          "Detailed plays are unavailable in this snapshot",
        );
        expect(html).toContain("may not have been retained or included");
        expect(html).toContain(
          "missing detail does not mean no plays occurred",
        );
        expect(html).not.toContain("not published yet");
        expect(html).not.toContain("Detailed plays are not retained");
        expect(html).not.toContain(
          "Scores and summary statistics remain available",
        );
        expect(html).not.toContain("observed plays");
        expect(html).not.toContain("0 loaded");
        expect(html).not.toContain("0 plays loaded");
        expect(html).not.toContain("No scoring events");
        expect(html).not.toContain("Scoring plays in loaded plays");
        expect(html).not.toContain("Load more plays");
      }
    },
  );
  test("upcoming game detail is not published yet, not missing due to retention", () => {
    const html = renderToStaticMarkup(
      h(NflGamePlays, {
        id: "123",
        completed: false,
        plays: [],
        playCount: 0,
        playDetailAvailable: false,
      }),
    );
    expect(html).toContain("Scoring detail unavailable");
    expect(
      html.match(/Play-by-play is not published yet for this game\./g),
    ).toHaveLength(2);
    expect(html).not.toContain("retained");
    expect(html).not.toContain(
      "Scores and summary statistics remain available",
    );
    expect(html).not.toContain("observed plays");
    expect(html).not.toContain("0 loaded");
    expect(html).not.toContain("0 plays loaded");
    expect(html).not.toContain("No scoring events");
    expect(html).not.toContain("No scoring plays available");
    expect(html).not.toContain("Load more plays");
  });
});
