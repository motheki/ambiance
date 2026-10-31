import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NflError } from "../src/lib/nflread";
const backend = vi.hoisted(() => ({
  getNflDataset: vi.fn(),
  importNflData: vi.fn(),
}));
vi.mock("../src/lib/nfl-server", () => backend);
import { GET } from "../src/app/api/nfl/route";
import { GET as CRON, maxDuration } from "../src/app/api/cron/nfl/route";
beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.unstubAllEnvs());

it("public GET bounds queries before DB, caches only success and sanitizes failures", async () => {
  expect(
    (await GET(new Request("http://localhost/api/nfl?season=2025&season=2026")))
      .status,
  ).toBe(400);
  expect(backend.getNflDataset).not.toHaveBeenCalled();
  backend.getNflDataset.mockResolvedValue({ schemaVersion: 1, season: 2026 });
  const response = await GET(
    new Request("http://localhost/api/nfl?season=2026"),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("s-maxage=300");
  expect(backend.getNflDataset).toHaveBeenCalledWith(2026);
  backend.getNflDataset.mockResolvedValue(null);
  const empty = await GET(new Request("http://localhost/api/nfl"));
  expect(await empty.json()).toBeNull();
  expect(empty.headers.get("cache-control")).toBe("no-store");
  backend.getNflDataset.mockRejectedValue(
    new Error("token sql private password"),
  );
  const failed = await GET(new Request("http://localhost/api/nfl"));
  expect(failed.status).toBe(503);
  expect(await failed.text()).not.toMatch(/token|sql|private|password/);
});
it("cron fails closed with missing/wrong/malformed bearer and NEVER invokes DB/source importer", async () => {
  vi.stubEnv("CRON_SECRET", "test-secret");
  for (const authorization of [
    undefined,
    "",
    "test-secret",
    "bearer test-secret",
    "Bearer wrong",
    "Bearer test-secret-extra",
    "x".repeat(4097),
  ]) {
    const response = await CRON(
      new Request("http://localhost/api/cron/nfl", {
        headers: authorization ? { authorization } : {},
      }),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  vi.stubEnv("CRON_SECRET", "");
  expect(
    (
      await CRON(
        new Request("http://localhost/api/cron/nfl", {
          headers: { authorization: "Bearer " },
        }),
      )
    ).status,
  ).toBe(401);
  expect(backend.importNflData).not.toHaveBeenCalled();
});
it("cron accepts only its configured secret, returns no-store and sanitized lock conflicts", async () => {
  vi.stubEnv("CRON_SECRET", "test-secret");
  const request = () =>
    new Request("http://localhost/api/cron/nfl", {
      headers: { authorization: "Bearer test-secret" },
    });
  backend.importNflData.mockResolvedValue({
    published: [],
    unchanged: [2025, 2026],
  });
  const result = await CRON(request());
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(backend.importNflData).toHaveBeenCalledOnce();
  backend.importNflData.mockRejectedValue(new NflError("IMPORT_CONFLICT", 409));
  expect((await CRON(request())).status).toBe(409);
  expect(maxDuration).toBe(240);
});
