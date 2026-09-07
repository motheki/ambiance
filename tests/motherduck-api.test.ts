import { beforeEach, expect, it, vi } from "vitest";
import { MotherDuckError, MAX_DRAFT_BYTES } from "../src/lib/motherduck";
import { readJson } from "../src/lib/motherduck-http";
import { makeBoard } from "./fixtures/board";
import { initial } from "../src/lib/draft";

const backend = vi.hoisted(() => ({
  getBoard: vi.fn(),
  getDraft: vi.fn(),
  saveDraft: vi.fn(),
}));
vi.mock("../src/lib/motherduck-server", () => ({ motherduck: backend }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
import { GET } from "../src/app/api/board/route";
import { POST, PUT } from "../src/app/api/draft/route";

const secret = "a".repeat(64);
const board = { ...makeBoard(), snapshotId: "fixture-snapshot" };
const saved = { state: initial(board), revision: 1 };
function request(body: unknown, method = "POST") {
  return new Request("http://localhost/api/draft", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
beforeEach(() => vi.resetAllMocks());

it("GET board returns Board/null with no-store and no secret material", async () => {
  for (const value of [board, null]) {
    backend.getBoard.mockResolvedValue(value);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual(value);
  }
});
it("POST reads a capability-protected draft and PUT returns the full SavedDraft", async () => {
  for (const value of [saved, null]) {
    backend.getDraft.mockResolvedValue(value);
    const response = await POST(request({ secret }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual(value);
    expect(backend.getDraft).toHaveBeenLastCalledWith(secret);
  }
  backend.saveDraft.mockResolvedValue(saved);
  const response = await PUT(
    request({ secret, state: saved.state, expectedRevision: 0 }, "PUT"),
  );
  expect(await response.json()).toEqual(saved);
  expect(backend.saveDraft).toHaveBeenCalledWith(secret, saved.state, 0);
});
it("rejects malformed JSON, wrong media type, arrays, and missing bodies before the database", async () => {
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
    const response = await POST(input);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code });
  }
  expect(backend.getDraft).not.toHaveBeenCalled();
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
  const streamed = new Request("http://localhost/api/draft", {
    method: "PUT",
    body: stream,
    duplex: "half",
    headers: { "Content-Type": "application/json", "Content-Length": "1" },
  } as RequestInit);
  const response = await PUT(streamed);
  expect(response.status).toBe(413);
  expect(await response.json()).toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  expect(cancel).toHaveBeenCalledOnce();
  expect(
    (
      await PUT(
        request({ secret, state: "é".repeat(MAX_DRAFT_BYTES / 2) }, "PUT"),
      )
    ).status,
  ).toBe(413);
  expect(backend.saveDraft).not.toHaveBeenCalled();
});
it("accepts exactly 256 KiB of valid JSON but rejects one extra byte", async () => {
  const exact = {
    text: "x".repeat(
      MAX_DRAFT_BYTES - Buffer.byteLength(JSON.stringify({ text: "" })),
    ),
  };
  expect(await readJson(request(exact))).toEqual(exact);
  expect((await POST(request({ text: exact.text + "x" }))).status).toBe(413);
});
it("returns safe codes/statuses and sanitizes unknown driver errors", async () => {
  for (const [code, status] of [
    ["INVALID_SECRET", 400],
    ["REVISION_CONFLICT", 409],
    ["BOARD_CHANGED", 409],
    ["NOT_CONFIGURED", 503],
  ] as const) {
    backend.getDraft.mockRejectedValue(
      new MotherDuckError(code, "Safe message.", status),
    );
    const response = await POST(request({ secret }));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code, message: "Safe message." });
    expect(response.headers.get("cache-control")).toContain("no-store");
  }
  backend.getBoard.mockRejectedValue(
    new Error(`password=private-token capability=${secret}`),
  );
  const response = await GET();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({
    code: "BACKEND_UNAVAILABLE",
    message: "The backend is unavailable. Please try again.",
  });
});
