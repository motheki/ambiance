// @vitest-environment node
import { expect, test, vi } from "vitest";
import { configure } from "sportsdataverse";
import { RESPONSE_BYTES, assetsUnchanged, mapLimit, sdv, sourceRecord, withSdv } from "./client";

// The library retries a request that produced no response; these cases are
// deterministic refusals, so one attempt is the whole test.
configure({ retries: 0 });
const scoreboard = () => sdv.nfl.espnNflScoreboard({ dates: 1994, limit: 1000 });
const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "content-type": "application/json" },
  });
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

test("library requests use the injected fetch, without credentials, and only inside a scope", async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => json({ events: [] }));
  expect(await withSdv(fetcher, undefined, scoreboard)).toEqual({ events: [] });
  const [url, init] = fetcher.mock.calls[0];
  expect(String(url)).toMatch(
    /^https:\/\/site\.api\.espn\.com\/apis\/site\/v2\/sports\/football\/nfl\/scoreboard\?/,
  );
  expect(init).toMatchObject({
    method: "GET",
    redirect: "manual",
    credentials: "omit",
  });
  expect(new Headers(init?.headers).get("authorization")).toBeNull();
  await expect(scoreboard()).rejects.toThrow();
});

test("a redirect to an unlisted host is refused before it is requested", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url) =>
      String(url).includes("espn.com") ? redirect("https://example.org/steal") : json({}),
    );
  await expect(withSdv(fetcher, undefined, scoreboard)).rejects.toThrow();
  expect(fetcher.mock.calls.map(([url]) => new URL(String(url)).hostname)).toEqual([
    "site.api.espn.com",
  ]);
});

test("an allowed redirect is followed hop by hop, and a redirect loop ends", async () => {
  const hop = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url) =>
      new URL(String(url)).hostname === "site.api.espn.com"
        ? redirect("https://site.web.api.espn.com/moved")
        : json({ events: [] }),
    );
  expect(await withSdv(hop, undefined, scoreboard)).toEqual({ events: [] });
  expect(hop).toHaveBeenCalledTimes(2);
  const loop = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => redirect("https://site.api.espn.com/again"));
  await expect(withSdv(loop, undefined, scoreboard)).rejects.toThrow();
  expect(loop).toHaveBeenCalledTimes(4);
});

test("a cleartext redirect is upgraded on an allowed host and refused elsewhere", async () => {
  const upgrade = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url) =>
      new URL(String(url)).pathname.startsWith("/apis")
        ? redirect("http://site.api.espn.com/moved")
        : json({ events: [] }),
    );
  expect(await withSdv(upgrade, undefined, scoreboard)).toEqual({ events: [] });
  expect(String(upgrade.mock.calls[1][0])).toBe("https://site.api.espn.com/moved");
  for (const location of ["http://example.org/moved", "http://site.api.espn.com:8080/moved"]) {
    const refused = vi.fn<typeof fetch>().mockImplementation(async () => redirect(location));
    await expect(withSdv(refused, undefined, scoreboard)).rejects.toThrow();
    expect(refused).toHaveBeenCalledTimes(1);
  }
});

test("the size cap applies to the bytes read, not to the declared length", async () => {
  const megabyte = new Uint8Array(1024 ** 2);
  let sent = 0;
  const fetcher = vi.fn<typeof fetch>().mockImplementation(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            // No Content-Length, and more data than the cap allows.
            if (sent++ > RESPONSE_BYTES / megabyte.byteLength + 2) controller.close();
            else controller.enqueue(megabyte);
          },
        }),
      ),
  );
  await expect(withSdv(fetcher, undefined, scoreboard)).rejects.toThrow();
  expect(sent).toBeLessThanOrEqual(RESPONSE_BYTES / megabyte.byteLength + 2);
  const declared = vi.fn<typeof fetch>().mockImplementation(
    async () =>
      new Response("{}", {
        headers: { "content-length": String(RESPONSE_BYTES + 1) },
      }),
  );
  await expect(withSdv(declared, undefined, scoreboard)).rejects.toThrow();
});

test("bounded fan-out keeps order and stops starting work after a failure", async () => {
  expect(await mapLimit([3, 1, 2], 2, async (n) => n * 2)).toEqual([6, 2, 4]);
  const started: number[] = [];
  await expect(
    mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
      started.push(n);
      if (n === 2) throw new Error("boom");
      await new Promise((resolve) => setTimeout(resolve, 5));
      return n;
    }),
  ).rejects.toThrow("boom");
  expect(started.length).toBeLessThan(6);
});

const ASSET = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download";
const CDN = "https://release-assets.githubusercontent.com/signed";
/** GitHub redirects a release download to its asset CDN, which validates it. */
const releases = (etags: Record<string, string | null>, status = 200) =>
  vi.fn<typeof fetch>().mockImplementation(async (url) => {
    const { hostname, pathname } = new URL(String(url));
    if (hostname === "github.com") return redirect(`${CDN}${pathname}`);
    const etag = etags[pathname.split("/").at(-1)!];
    return new Response(null, { status, headers: etag ? { etag } : {} });
  });

test("an acquisition records each release file's validator and every other host it read", async () => {
  const record = sourceRecord();
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url) => {
    const { hostname } = new URL(String(url));
    if (hostname === "github.com") return redirect(`${CDN}/teams.parquet`);
    if (hostname === "release-assets.githubusercontent.com")
      return new Response("not parquet", { headers: { etag: '"0xTEAMS"' } });
    return json({ events: [] });
  });
  await withSdv(
    fetcher,
    undefined,
    async () => {
      await scoreboard();
      // The file is not a parquet file; only the request it made matters here.
      await sdv.cfb.loadCfbTeams({ seasons: 2025 }).catch(() => undefined);
    },
    record,
  );
  expect([...record.otherHosts]).toEqual(["site.api.espn.com"]);
  expect([...record.assets]).toEqual([
    [`${ASSET}/espn_cfb_teams/cfb_teams_2025.parquet`, '"0xTEAMS"'],
  ]);
  // Nothing is recorded unless the caller asked for a record.
  await withSdv(fetcher, undefined, scoreboard);
  expect(record.otherHosts.size).toBe(1);
});

test("a file without a strong validator is recorded as not comparable", async () => {
  for (const headers of [{}, { etag: 'W/"weak"' }] as Record<string, string>[]) {
    const record = sourceRecord();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async (url) =>
        new URL(String(url)).hostname === "github.com"
          ? redirect(`${CDN}/teams.parquet`)
          : new Response("not parquet", { headers }),
      );
    await withSdv(
      fetcher,
      undefined,
      () => sdv.cfb.loadCfbTeams({ seasons: 2025 }).catch(() => undefined),
      record,
    );
    expect([...record.assets.values()]).toEqual([null]);
  }
});

test("the header-only check answers unchanged only when every validator still matches", async () => {
  const assets = [
    { url: `${ASSET}/a/a.parquet`, etag: '"a1"' },
    { url: `${ASSET}/b/b.parquet`, etag: '"b1"' },
  ];
  const signal = AbortSignal.timeout(5_000);
  const same = releases({ "a.parquet": '"a1"', "b.parquet": '"b1"' });
  expect(await assetsUnchanged(assets, same, signal)).toBe(true);
  // One HEAD per hop, never a download.
  expect(same).toHaveBeenCalledTimes(4);
  expect(same.mock.calls.every(([, init]) => init?.method === "HEAD")).toBe(true);
  expect(same.mock.calls.every(([, init]) => init?.redirect === "manual")).toBe(true);

  const replaced = releases({ "a.parquet": '"a1"', "b.parquet": '"b2"' });
  expect(await assetsUnchanged(assets, replaced, signal)).toBe(false);
  expect(await assetsUnchanged(assets, releases({ "a.parquet": '"a1"' }), signal)).toBe(false);
  expect(await assetsUnchanged(assets, releases({}, 404), signal)).toBe(false);
  // Nothing to compare is never "unchanged".
  expect(await assetsUnchanged([], same, signal)).toBe(false);
  expect(
    await assetsUnchanged([{ url: "https://example.org/a.parquet", etag: '"a1"' }], same, signal),
  ).toBe(false);
});

test("the check refuses a redirect to an unlisted host before requesting it", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => redirect("https://example.org/steal"));
  await expect(
    assetsUnchanged(
      [{ url: `${ASSET}/a/a.parquet`, etag: '"a1"' }],
      fetcher,
      AbortSignal.timeout(5_000),
    ),
  ).rejects.toThrow("UNEXPECTED_SOURCE_URL");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
