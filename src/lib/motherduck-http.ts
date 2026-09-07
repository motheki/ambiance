import { MAX_DRAFT_BYTES, MotherDuckError } from "./motherduck";

export function jsonResponse(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store, private, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
export function errorResponse(error: unknown): Response {
  if (error instanceof MotherDuckError) {
    return jsonResponse(
      { code: error.code, message: error.message },
      error.status,
    );
  }
  return jsonResponse(
    {
      code: "BACKEND_UNAVAILABLE",
      message: "The backend is unavailable. Please try again.",
    },
    503,
  );
}

/** Stream and bound raw bytes before parsing; Content-Length alone is not trustworthy. */
export async function readJson(
  request: Request,
): Promise<Record<string, unknown>> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    throw new MotherDuckError(
      "UNSUPPORTED_MEDIA_TYPE",
      "Use application/json.",
      415,
    );
  }
  if (Number(request.headers.get("content-length")) > MAX_DRAFT_BYTES) {
    throw new MotherDuckError(
      "PAYLOAD_TOO_LARGE",
      "Request exceeds 256 KiB.",
      413,
    );
  }
  const reader = request.body?.getReader();
  if (!reader)
    throw new MotherDuckError("INVALID_JSON", "A JSON object is required.");
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_DRAFT_BYTES) {
        await reader.cancel().catch(() => {});
        throw new MotherDuckError(
          "PAYLOAD_TOO_LARGE",
          "Request exceeds 256 KiB.",
          413,
        );
      }
      chunks.push(value);
    }
    const parsed: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error();
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof MotherDuckError) throw error;
    throw new MotherDuckError(
      "INVALID_JSON",
      "A valid JSON object is required.",
    );
  } finally {
    reader.releaseLock();
  }
}
