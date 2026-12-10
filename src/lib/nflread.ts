/** Browser-safe validation only. Data acquisition lives in convex/nflverse/. */
export const NFL_APP_SEASONS = [2025, 2026] as const;
export const MAX_NFL_PLAYERS = 4000;
export const MAX_NFL_BYTES = 4 * 1024 * 1024;
export type NflRow = Record<string, unknown>;
export class NflError extends Error {
  readonly digest: string;
  constructor(
    public readonly code: string,
    public readonly status = 503,
  ) {
    super(
      status === 400 ? "Invalid football request." : "Football data is temporarily unavailable.",
    );
    this.name = "NflError";
    // Only a public code and status survive where production redacts a server error.
    this.digest = `FOOTBALL_ERROR:${status}:${code}`;
  }
}
export function validateNflSeason(
  season: unknown,
  currentYear = new Date().getUTCFullYear(),
): number {
  if (
    typeof season !== "number" ||
    !Number.isInteger(season) ||
    season < 1920 ||
    season > currentYear
  )
    throw new NflError("INVALID_SEASON", 400);
  return season;
}
export function parseNflSeason(params: URLSearchParams): number | undefined {
  if ([...params.keys()].some((key) => key !== "season") || params.getAll("season").length > 1)
    throw new NflError("INVALID_SEASON", 400);
  const value = params.get("season");
  if (value === null) return undefined;
  if (!/^\d{4}$/.test(value)) throw new NflError("INVALID_SEASON", 400);
  return validateNflSeason(Number(value));
}
export function nflErrorResponse(error: unknown): Response {
  const digest =
    error && typeof error === "object" && "digest" in error && typeof error.digest === "string"
      ? /^FOOTBALL_ERROR:(400|404|503):([A-Z_]{1,64})$/.exec(error.digest)
      : null;
  const safe =
    error instanceof NflError
      ? error
      : digest
        ? new NflError(digest[2], Number(digest[1]))
        : new NflError("BACKEND_UNAVAILABLE");
  return Response.json(
    { code: safe.code, message: safe.message },
    {
      status: safe.status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

/** Public responses credit a publisher only: no acquisition URLs, file names or
 * licence notes that would describe how the data is collected. */
export function publicSources<T>(value: T): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(record)) {
    if (key === "sources" && Array.isArray(field)) {
      const names = new Set(
        field.map((source) => {
          const name = String((source as { name?: unknown })?.name);
          return /espn/i.test(name) ? "ESPN" : /^nfl\.com$/i.test(name) ? "NFL.com" : "nflverse";
        }),
      );
      out[key] = [...names].map((name) => ({ name }));
    } else if (field && typeof field === "object" && !Array.isArray(field)) {
      out[key] = publicSources(field);
    } else out[key] = field;
  }
  return out as T;
}
