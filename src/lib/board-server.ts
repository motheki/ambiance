import "server-only";
import { connection } from "next/server";
import { isConfigured, motherduck } from "./motherduck-server";
import type { Board } from "./board-types";

export type BoardResult =
  | { kind: "setup" }
  | { kind: "empty" }
  | { kind: "unreachable" }
  | { kind: "ready"; board: Board };

/** Mutable backend state is deliberately never put in a Next.js cache. */
export async function loadBoard(): Promise<BoardResult> {
  await connection();
  if (!isConfigured()) return { kind: "setup" };
  try {
    const board = await motherduck.getBoard();
    return board ? { kind: "ready", board } : { kind: "empty" };
  } catch {
    // Keep the static shell useful even while the backend is unavailable.
    return { kind: "unreachable" };
  }
}
