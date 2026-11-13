// @vitest-environment node
import { expect, test, vi } from "vitest";
import { parquetWriteBuffer } from "hyparquet-writer";
import {
  decodeAsset,
  download,
  fetchSeason,
  rangeSource,
  seasonAssets,
} from "./source";
import { buildSeason } from "./model";
import { documents } from "./documents";

const base = "https://github.com/nflverse/nflverse-data/releases/download/";
function parquet(rows: Record<string, string | number | null>[]): ArrayBuffer {
  return parquetWriteBuffer({
    columnData: Object.keys(rows[0]).map((name) => ({
      name,
      data: rows.map((r) => r[name]),
      type: rows.some((r) => typeof r[name] === "number") ? "DOUBLE" : "STRING",
    })),
  });
}
const player = {
  season: 2024,
  team: "KC",
  gsis_id: "00-0000001",
  full_name: "Test Player",
  position: "QB",
  gsis_it_id: 58115,
  esb_id: "TES000001",
};
const schedule = {
  season: 2024,
  game_id: "2024_01_KC_BUF",
  game_type: "REG",
  week: 1,
  away_team: "KC",
  home_team: "BUF",
  gameday: "2024-09-08",
  gametime: "13:00",
  home_score: 7,
  away_score: 0,
};
const weekly = {
  season: 2024,
  season_type: "REG",
  week: 1,
  team: "KC",
  player_id: "00-0000001",
  passing_yards: 0,
  passing_tds: null,
};

test("canonical assets select WEEK grain, and older seasons do not invent statistics", () => {
  const modern = seasonAssets(2024);
  expect(modern.map((a) => a.path)).toEqual([
    "teams/teams_colors_logos",
    "players/players",
    "rosters/roster_2024",
    "schedules/games",
    "stats_player/stats_player_week_2024",
    "stats_team/stats_team_week_2024",
    "pbp/play_by_play_2024",
  ]);
  expect(seasonAssets(1920).map((a) => a.dataset)).toEqual([
    "teams",
    "players",
    "rosters",
    "schedules",
  ]);
  for (const year of [1919, 2024.5, NaN, 9999])
    expect(() => seasonAssets(year)).toThrow("INVALID_SEASON");
});
test("real Parquet decoding projects columns, preserves zero/null and source IDs", async () => {
  const asset = seasonAssets(2024).find((a) => a.dataset === "playerStats")!;
  const rows = await decodeAsset(
    parquet([
      {
        ...weekly,
        gsis_it_id: 58115,
        esb_id: "TES000001",
        unused: "not retained",
      },
    ]),
    asset,
    2024,
  );
  expect(rows[0]).toMatchObject({
    player_id: "00-0000001",
    passing_yards: "0",
    passing_tds: "",
    gsis_it_id: "58115",
    esb_id: "TES000001",
  });
  expect(rows[0]).not.toHaveProperty("unused");
});
test.each([
  "name",
  "first_name",
  "last_name",
  "position_group",
  "source_record_id",
])(
  "decoding cannot erase the %s identity descriptor from an incomplete weekly provider ID",
  async (field) => {
    const asset = seasonAssets(2024).find((a) => a.dataset === "playerStats")!;
    const rows = await decodeAsset(
      parquet([{ ...weekly, player_id: "0", [field]: "identity supplied" }]),
      asset,
      2024,
    );
    const result = buildSeason({
      season: 2024,
      retrievedAt: "2026-11-01T00:00:00Z",
      sources: [],
      teams: [],
      players: [],
      rosters: [],
      teamStats: [],
      playerStats: rows,
      schedules: [
        Object.fromEntries(
          Object.entries(schedule).map(([key, value]) => [key, String(value)]),
        ),
      ],
    });
    expect(result.unattributed[0].sourceIdentity[field]).toBe(
      "identity supplied",
    );
    expect(result.unattributed[0].playerId).toBeNull();
    expect(result.players).toEqual([]);
  },
);

test("schema changes and mismatched yearly source rows fail closed", async () => {
  const asset = seasonAssets(2024).find((a) => a.dataset === "playerStats")!;
  await expect(
    decodeAsset(parquet([{ season: 2024 }]), asset, 2024),
  ).rejects.toThrow("SOURCE_SCHEMA_CHANGED");
  await expect(
    decodeAsset(parquet([{ ...weekly, season: 2023 }]), asset, 2024),
  ).rejects.toThrow("SOURCE_SEASON_MISMATCH");
  await expect(decodeAsset(new ArrayBuffer(0), asset, 2024)).rejects.toThrow(
    "INVALID_SOURCE_SIZE",
  );
});
test("ID-less roster records get distinct stable local observation IDs, never name matches", async () => {
  const asset = seasonAssets(1920).find((a) => a.dataset === "rosters")!;
  const row = {
    season: 1920,
    team: "ABC",
    full_name: "Same Name",
    gsis_id: null,
    espn_id: "NA",
    pfr_id: null,
  };
  const file = parquet([row, row]);
  const first = await decodeAsset(file, asset, 1920);
  const again = await decodeAsset(file, asset, 1920);
  expect(first).toEqual(again);
  expect(first[0].source_record_id).toMatch(/^roster-[a-f0-9]{20}$/);
  expect(first[0].source_record_id).not.toBe(first[1].source_record_id);
  const later = await decodeAsset(
    parquet([{ ...row, season: 1921 }]),
    seasonAssets(1921).find((a) => a.dataset === "rosters")!,
    1921,
  );
  expect(later[0].source_record_id).not.toBe(first[0].source_record_id);
  const native = await decodeAsset(
    parquet([player]),
    seasonAssets(2024).find((a) => a.dataset === "rosters")!,
    2024,
  );
  expect(native[0]).not.toHaveProperty("source_record_id");
});

test("all-year schedules are scoped before entering the seasonal model", async () => {
  const asset = seasonAssets(2024).find((a) => a.dataset === "schedules")!;
  const rows = await decodeAsset(
    parquet([schedule, { ...schedule, season: 2023 }]),
    asset,
    2024,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].season).toBe("2024");
});
test("range decoding preserves selected columns while skipping unused compressed data", async () => {
  const file = parquet([{ ...weekly, unused: "unused column".repeat(10_000) }]);
  const requests: { start: number; end: number }[] = [];
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_, init) => {
    expect(init).toMatchObject({ credentials: "omit", redirect: "manual" });
    const headers = new Headers(init?.headers);
    const range = headers.get("range")!;
    const start = Number(range.match(/^bytes=(\d+)-/)![1]);
    const end = Number(range.match(/-(\d+)$/)![1]) + 1;
    if (requests.length) expect(headers.get("if-match")).toBe('"version-1"');
    requests.push({ start, end });
    return new Response(file.slice(start, end), {
      status: 206,
      headers: {
        etag: '"version-1"',
        "content-range": `bytes ${start}-${end - 1}/${file.byteLength}`,
        "content-length": String(end - start),
      },
    });
  });
  const asset = seasonAssets(2024).find((a) => a.dataset === "playerStats")!;
  const remote = await rangeSource(
    `${base}stats_player/stats_player_week_2024.parquet`,
    fetcher,
  );
  expect(await decodeAsset(remote, asset, 2024)).toEqual(
    await decodeAsset(file, asset, 2024),
  );
  expect(
    requests.reduce((sum, range) => sum + range.end - range.start, 0),
  ).toBeLessThan(file.byteLength);
});

test.each(["etag", "range", "ignored", "size"])(
  "range sources reject %s changes between slices",
  async (change) => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(new Uint8Array(4), {
          status: 206,
          headers: {
            etag: '"v1"',
            "content-range": "bytes 0-3/100",
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array(8), {
          status: change === "ignored" ? 200 : 206,
          headers: {
            etag: change === "etag" ? '"v2"' : '"v1"',
            "content-range":
              change === "range"
                ? "bytes 1-8/100"
                : change === "size"
                  ? "bytes 0-7/101"
                  : "bytes 0-7/100",
          },
        }),
      );
    const source = await rangeSource(`${base}players/players.parquet`, fetcher);
    await expect(source.slice(0, 8)).rejects.toThrow("SOURCE_RANGE_CHANGED");
  },
);

test("range responses fail closed on weak version validators, oversize files and unsafe redirects", async () => {
  for (const headers of [
    { etag: 'W/"v1"', "content-range": "bytes 0-3/100" },
    { etag: '"v1"', "content-range": "bytes 0-3/1000000000" },
  ]) {
    await expect(
      rangeSource(
        `${base}players/players.parquet`,
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(
            new Response(new Uint8Array(8), { status: 206, headers }),
          ),
      ),
    ).rejects.toThrow("INVALID_SOURCE_RANGE");
  }
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(null, {
      status: 302,
      headers: { location: "http://localhost/private" },
    }),
  );
  await expect(
    rangeSource(`${base}players/players.parquet`, fetcher),
  ).rejects.toThrow("UNEXPECTED_SOURCE_URL");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test.each([true, false])(
  "range slices reject truncated bodies with declared length %s",
  async (declared) => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(new Uint8Array(4), {
          status: 206,
          headers: {
            etag: '"v1"',
            "content-range": "bytes 0-3/100",
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array(7), {
          status: 206,
          headers: {
            etag: '"v1"',
            "content-range": "bytes 20-27/100",
            ...(declared ? { "content-length": "8" } : {}),
          },
        }),
      );
    const source = await rangeSource(`${base}players/players.parquet`, fetcher);
    await expect(source.slice(20, 28)).rejects.toThrow("TRUNCATED_SOURCE");
  },
);

test("range source transfer accounting bounds repeated requests before issuing more network I/O", async () => {
  const size = 80 * 1024 ** 2;
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(new Uint8Array(4), {
        status: 206,
        headers: {
          etag: '"v1"',
          "content-range": `bytes 0-3/${size}`,
        },
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 412 }));
  const source = await rangeSource(`${base}players/players.parquet`, fetcher);
  await expect(source.slice(0, size)).rejects.toThrow("SOURCE_RANGE_CHANGED");
  await expect(source.slice(0, size)).rejects.toThrow("SOURCE_TRANSFER_LIMIT");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test("source requests never send credentials and only follow the release CDN", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: {
          location:
            "https://release-assets.githubusercontent.com/asset?signature=test",
        },
      }),
    )
    .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));
  expect(
    new Uint8Array(await download(`${base}players/players.parquet`, fetcher)),
  ).toEqual(new Uint8Array([1, 2, 3]));
  for (const [, init] of fetcher.mock.calls) {
    expect(init).toMatchObject({ credentials: "omit", redirect: "manual" });
    expect(init?.headers).toBeUndefined();
  }
  const blocked = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(null, {
      status: 302,
      headers: { location: "http://127.0.0.1/private" },
    }),
  );
  await expect(
    download(`${base}players/players.parquet`, blocked),
  ).rejects.toThrow("UNEXPECTED_SOURCE_URL");
  expect(blocked).toHaveBeenCalledTimes(1);
  await expect(
    download("https://example.com/data.parquet", blocked),
  ).rejects.toThrow("UNEXPECTED_SOURCE_URL");
});
test("failed, oversized, truncated and looping source responses are rejected", async () => {
  const url = `${base}players/players.parquet`;
  await expect(
    download(
      url,
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 404 })),
    ),
  ).rejects.toThrow("SOURCE_HTTP_404");
  await expect(
    download(
      url,
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response("x", {
          headers: { "content-length": String(81 * 1024 * 1024) },
        }),
      ),
    ),
  ).rejects.toThrow("SOURCE_TOO_LARGE");
  await expect(
    download(
      url,
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          new Response("x", { headers: { "content-length": "3" } }),
        ),
    ),
  ).rejects.toThrow("TRUNCATED_SOURCE");
  await expect(
    download(
      url,
      vi
        .fn<typeof fetch>()
        .mockImplementation(
          async () =>
            new Response(null, { status: 302, headers: { location: url } }),
        ),
    ),
  ).rejects.toThrow("SOURCE_REDIRECT_LIMIT");
});
test("direct source bytes become typed native documents without local files", async () => {
  const inputs = {
    teams: [
      { team_abbr: "KC", team_name: "Kansas City" },
      { team_abbr: "BUF", team_name: "Buffalo" },
    ],
    players: [player],
    rosters: [player],
    schedules: [schedule],
    playerStats: [weekly],
    teamStats: [weekly],
    plays: [
      {
        season: 2024,
        game_id: schedule.game_id,
        play_id: 1,
        desc: "Test play",
        qtr: 1,
        time: "15:00",
      },
    ],
  };
  const assets = seasonAssets(2024);
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url) => {
    const asset = assets.find(
      (a) => String(url) === `${base}${a.path}.parquet`,
    );
    if (!asset) throw new Error("Unexpected URL");
    return new Response(parquet(inputs[asset.dataset]));
  });
  const input = await fetchSeason(2024, fetcher);
  const projection = buildSeason(input);
  const rows = [...documents(projection)];
  expect(fetcher).toHaveBeenCalledTimes(7);
  expect(input.sources).toHaveLength(7);
  expect(rows.find((r) => r.kind === "players")?.data).toMatchObject({
    player: { passingYards: 0, passingTds: null },
  });
  expect(rows.find((r) => r.kind === "plays")?.data).toMatchObject({
    play: { text: "Test play" },
  });
  expect(
    rows.every(
      (r) => typeof r.data === "object" && !(r.data instanceof ArrayBuffer),
    ),
  ).toBe(true);
});

test("bounded Parquet row windows preserve order, nulls and duplicate ordinals across boundaries", async () => {
  const asset = seasonAssets(1920).find((a) => a.dataset === "rosters")!;
  const row = {
    season: 1920,
    team: "ABC",
    full_name: "Same Name",
    gsis_id: null,
  };
  const rows = await decodeAsset(
    parquet(Array.from({ length: 8200 }, () => row)),
    asset,
    1920,
  );
  expect(rows).toHaveLength(8200);
  expect(new Set(rows.map((r) => r.source_record_id)).size).toBe(8200);
  expect(rows[8192]).toMatchObject({
    season: "1920",
    team: "ABC",
    gsis_id: "",
  });
  const repeat = await decodeAsset(
    parquet(Array.from({ length: 8200 }, () => row)),
    asset,
    1920,
  );
  expect(repeat.map((r) => r.source_record_id)).toEqual(
    rows.map((r) => r.source_record_id),
  );
});
