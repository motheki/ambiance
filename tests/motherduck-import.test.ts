import { afterEach, expect, it, vi } from "vitest";
import { makeBoard } from "./fixtures/board";
import { MAX_BOARD_BYTES } from "../src/lib/motherduck-validation";

const io = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("node:fs/promises", () => io);
import { main, readBoardFile } from "../scripts/import-motherduck";

function file(contents: string | Buffer) {
  const bytes = Buffer.from(contents);
  let offset = 0;
  const handle = {
    read: vi.fn(async (target: Buffer, start: number, count: number) => {
      const size = Math.min(count, bytes.length - offset);
      bytes.copy(target, start, offset, offset + size);
      offset += size;
      return { bytesRead: size };
    }),
    close: vi.fn(async () => {}),
  };
  io.open.mockResolvedValue(handle);
  return handle;
}
afterEach(() => {
  vi.restoreAllMocks();
  io.open.mockReset();
});

it("defaults to offline validation, with no config or connection required", async () => {
  const handle = file(JSON.stringify(makeBoard()));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await main([], {});
  expect(io.open).toHaveBeenCalledWith(
    expect.stringContaining("data/draft/draft-board.json"),
    "r",
  );
  expect(log).toHaveBeenCalledWith(
    "Validated 24 players; dry run, no database connection or writes.",
  );
  expect(handle.close).toHaveBeenCalledOnce();
});
it("requires explicit matching database confirmation before any apply", async () => {
  file(JSON.stringify(makeBoard()));
  const env = {
    AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
    AMBIANCE_MOTHERDUCK_DATABASE: "synthetic_db",
    AMBIANCE_MOTHERDUCK_TOKEN: "synthetic-token",
  };
  await expect(
    main(["--apply", "--confirm-database", "different"], env),
  ).rejects.toMatchObject({ code: "INVALID_IMPORT" });
});
it("rejects incompatible modes and explains usage without opening the board", async () => {
  await expect(main(["--apply", "--dry-run"], {})).rejects.toMatchObject({
    code: "INVALID_IMPORT",
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  await main(["--help"], {});
  expect(io.open).not.toHaveBeenCalled();
});
it("bounds file bytes and always closes rejected files", async () => {
  for (const contents of [
    Buffer.alloc(MAX_BOARD_BYTES + 1),
    Buffer.from("{"),
    Buffer.from([0xff, 0xfe]),
    Buffer.from("[]"),
  ]) {
    const handle = file(contents);
    await expect(readBoardFile("synthetic.json")).rejects.toMatchObject({
      code: "INVALID_IMPORT",
    });
    expect(handle.close).toHaveBeenCalledOnce();
  }
});
