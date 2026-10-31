import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotherDuckError, MAX_DRAFT_BYTES } from "../src/lib/motherduck";
import { errorResponse, readJson } from "../src/lib/motherduck-http";

const backend = vi.hoisted(() => ({
  getBoard: vi.fn(),
  getDraft: vi.fn(),
  saveDraft: vi.fn(),
}));
vi.mock("../src/lib/motherduck-server", () => ({ motherduck: backend }));
import * as board from "../src/app/api/board/route";
import * as draft from "../src/app/api/draft/route";

function request(body: unknown, method = "POST") {
  return new Request("http://localhost/utility-test", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  for (const method of Object.values(backend))
    expect(method).not.toHaveBeenCalled();
});

for (const [name, route] of [
  ["board", board],
  ["draft", draft],
] as const) {
  describe(`retired /api/${name}`, () => {
    for (const method of [
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "HEAD",
      "OPTIONS",
    ] as const) {
      it(`${method} returns fixed 410 without consulting the private backend`, async () => {
        // These handlers intentionally have zero arguments: no request parsing,
        // credentials, body validation or backend availability can affect them.
        for (const fn of Object.values(backend)) {
          fn.mockImplementation(() => {
            throw new Error("Private backend must not be reached");
          });
        }
        const response = route[method]();
        expect(response.status).toBe(410);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(response.headers.get("x-content-type-options")).toBe("nosniff");
        expect(await response.json()).toEqual({
          code: "GONE",
          message: `The public ${name} API has been retired.`,
        });
      });
    }
  });
}

// Retirement must not remove the HTTP utility's own validation/boundary coverage.
describe("readJson directly", () => {
  it("rejects malformed JSON, wrong media type, arrays, scalars and missing bodies", async () => {
    const cases: [Request, number, string][] = [
      [
        new Request("http://localhost", { method: "POST", body: "{}" }),
        415,
        "UNSUPPORTED_MEDIA_TYPE",
      ],
      [
        new Request("http://localhost", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{",
        }),
        400,
        "INVALID_JSON",
      ],
      [request([]), 400, "INVALID_JSON"],
      [request(null), 400, "INVALID_JSON"],
      [request("text"), 400, "INVALID_JSON"],
      [request(1), 400, "INVALID_JSON"],
      [
        new Request("http://localhost", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        }),
        400,
        "INVALID_JSON",
      ],
    ];
    for (const [input, status, code] of cases) {
      await expect(readJson(input)).rejects.toMatchObject({ status, code });
    }
  });

  it("accepts a JSON object with a charset media-type parameter", async () => {
    const input = request({ text: "é", nested: { valid: true } });
    input.headers.set("Content-Type", "Application/JSON; charset=utf-8");
    await expect(readJson(input)).resolves.toEqual({
      text: "é",
      nested: { valid: true },
    });
  });

  it("bounds UTF-8 bytes, including chunked bodies and dishonest Content-Length", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_DRAFT_BYTES));
        controller.enqueue(new Uint8Array(1));
      },
      cancel,
    });
    const streamed = new Request("http://localhost/utility-test", {
      method: "PUT",
      body: stream,
      duplex: "half",
      headers: { "Content-Type": "application/json", "Content-Length": "1" },
    } as RequestInit);
    await expect(readJson(streamed)).rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
    expect(cancel).toHaveBeenCalledOnce();
    await expect(
      readJson(request({ text: "é".repeat(MAX_DRAFT_BYTES / 2) })),
    ).rejects.toMatchObject({ status: 413, code: "PAYLOAD_TOO_LARGE" });
  });

  it("rejects an oversized declared length without consuming the body", async () => {
    const input = request({});
    input.headers.set("Content-Length", String(MAX_DRAFT_BYTES + 1));
    await expect(readJson(input)).rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
    expect(input.bodyUsed).toBe(false);
  });

  it("accepts exactly 256 KiB of valid JSON but rejects one extra byte", async () => {
    expect(MAX_DRAFT_BYTES).toBe(256 * 1024);
    const exact = {
      text: "x".repeat(
        MAX_DRAFT_BYTES - Buffer.byteLength(JSON.stringify({ text: "" })),
      ),
    };
    expect(Buffer.byteLength(JSON.stringify(exact))).toBe(256 * 1024);
    await expect(readJson(request(exact))).resolves.toEqual(exact);
    await expect(
      readJson(request({ text: exact.text + "x" })),
    ).rejects.toMatchObject({ status: 413, code: "PAYLOAD_TOO_LARGE" });
  });

  it("rejects invalid UTF-8 rather than silently replacing bytes", async () => {
    const input = new Request("http://localhost/utility-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: new Uint8Array([123, 34, 120, 34, 58, 34, 255, 34, 125]),
    });
    await expect(readJson(input)).rejects.toMatchObject({
      status: 400,
      code: "INVALID_JSON",
    });
  });
});

it("errorResponse directly preserves safe errors and sanitizes unknown driver errors", async () => {
  for (const [code, status] of [
    ["INVALID_SECRET", 400],
    ["REVISION_CONFLICT", 409],
    ["BOARD_CHANGED", 409],
    ["NOT_CONFIGURED", 503],
  ] as const) {
    const response = errorResponse(
      new MotherDuckError(code, "Safe message.", status),
    );
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code, message: "Safe message." });
    expect(response.headers.get("cache-control")).toContain("no-store");
  }
  const response = errorResponse(new Error("synthetic private driver detail"));
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({
    code: "BACKEND_UNAVAILABLE",
    message: "The backend is unavailable. Please try again.",
  });
});
