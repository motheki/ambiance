// @vitest-environment node
import { expect, test, vi } from "vitest";
import { configure } from "sportsdataverse";
import { RESPONSE_BYTES, mapLimit, sdv, withSdv } from "./client";

// The library retries a request that produced no response; these cases are
// deterministic refusals, so one attempt is the whole test.
configure({ retries: 0 });
const scoreboard = () => sdv.nfl.espnNflScoreboard({ dates: 1994, limit: 1000 });
const json = (value: unknown) =>
  new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

test("library requests use the injected fetch, without credentials, and only inside a scope", async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => json({ events: [] }));
  expect(await withSdv(fetcher, undefined, scoreboard)).toEqual({ events: [] });
  const [url, init] = fetcher.mock.calls[0];
  expect(String(url)).toMatch(
    /^https:\/\/site\.api\.espn\.com\/apis\/site\/v2\/sports\/football\/nfl\/scoreboard\?/,
  );
  expect(init).toMatchObject({ method: "GET", redirect: "manual", credentials: "omit" });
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
  const declared = vi
    .fn<typeof fetch>()
    .mockImplementation(
      async () => new Response("{}", { headers: { "content-length": String(RESPONSE_BYTES + 1) } }),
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
