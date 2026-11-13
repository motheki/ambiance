/** Reject missing reads inside `use cache`; never store a successful null entry.
 * Next's cache handler discards errored streams. The digest survives production
 * RSC error redaction, unlike a custom Error subclass or its message.
 */
const MISSING_DIGEST = "FOOTBALL_MISSING_RESULT";
export function requireFootballResult<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw Object.assign(new Error("Football record unavailable"), {
      digest: MISSING_DIGEST,
    });
  }
  return value;
}
export async function missingAs<T, F>(
  read: Promise<T>,
  fallback: F,
): Promise<T | F> {
  try {
    return await read;
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "digest" in error &&
      error.digest === MISSING_DIGEST
    )
      return fallback;
    throw error;
  }
}
