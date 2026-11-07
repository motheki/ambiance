import { expect, spyOn, test } from "bun:test";
import { createConnection, MotherDuckError } from "../../src/lib/motherduck";
import { environment } from "../fixtures/environment";

for (const phase of ["connect", "query"] as const) {
  test(`expired trial during ${phase} is diagnosed without exposing driver details`, async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    let closed = false;
    const error = Object.assign(
      new Error(
        "could not connect to database: Your MotherDuck trial has ended. private-token",
      ),
      { code: "22023", detail: "private-query-data" },
    );
    const operation = createConnection({
      environment,
      clientFactory: () => ({
        async connect() {
          if (phase === "connect") throw error;
        },
        async query() {
          throw error;
        },
        async end() {
          closed = true;
        },
      }),
    });
    try {
      await expect(
        operation((client) => client.query("SELECT 1")),
      ).rejects.toMatchObject({
        name: "MotherDuckError",
        code: "BACKEND_UNAVAILABLE",
        status: 503,
        message: "The backend is unavailable. Please try again.",
      });
      expect(log.mock.calls).toEqual([
        ["[motherduck] Backend operation failed", { reason: "TRIAL_EXPIRED" }],
      ]);
      expect(closed).toBe(true);
    } finally {
      log.mockRestore();
    }
  });
}

test("unknown errors stay redacted and application errors are not misclassified", async () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  const operation = createConnection({
    environment,
    clientFactory: () => ({
      async connect() {},
      async query() {
        return { rows: [] };
      },
      async end() {},
    }),
  });
  try {
    await expect(
      operation(async () => {
        throw Object.assign(new Error("private-token"), {
          code: "private-token",
        });
      }),
    ).rejects.toThrow("The backend is unavailable. Please try again.");
    expect(log.mock.calls).toEqual([
      [
        "[motherduck] Backend operation failed",
        { reason: "BACKEND_UNAVAILABLE" },
      ],
    ]);
    log.mockClear();
    const expected = new MotherDuckError(
      "NOT_CONFIGURED",
      "Configure the backend.",
    );
    await expect(
      operation(async () => {
        throw expected;
      }),
    ).rejects.toBe(expected);
    await operation(async () => "healthy");
    expect(log).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
