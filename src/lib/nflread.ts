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
      status === 400
        ? "Invalid football request."
        : "Football data is temporarily unavailable.",
    );
    this.name = "NflError";
    // Preserve only a public code/status through production `use cache` error redaction.
    this.digest = `FOOTBALL_ERROR:${status}:${code}`;
  }
}
export function validateNflSeason(season: unknown): number {
  if (
    typeof season !== "number" ||
    !Number.isInteger(season) ||
    season < 1920 ||
    season > new Date().getUTCFullYear()
  )
    throw new NflError("INVALID_SEASON", 400);
  return season;
}
export function parseNflSeason(params: URLSearchParams): number | undefined {
  if (
    [...params.keys()].some((key) => key !== "season") ||
    params.getAll("season").length > 1
  )
    throw new NflError("INVALID_SEASON", 400);
  const value = params.get("season");
  if (value === null) return undefined;
  if (!/^\d{4}$/.test(value)) throw new NflError("INVALID_SEASON", 400);
  return validateNflSeason(Number(value));
}
export function nflErrorResponse(error: unknown): Response {
  const digest =
    error &&
    typeof error === "object" &&
    "digest" in error &&
    typeof error.digest === "string"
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
