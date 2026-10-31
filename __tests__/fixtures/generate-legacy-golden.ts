/** Explicit developer command, never imported by tests. Stores no legacy source. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { makeBoard } from "./board";
import {
  GOLDEN_PLAYER_COUNT,
  GOLDEN_SCENARIOS,
  traceDraft,
} from "./legacy-trace";
import type { DraftEngine } from "./legacy-trace";

const revision = process.argv[2] ?? "@-";
const sourcePath = "src/ambiance/draft_engine.js";
const source = execFileSync(
  "jj",
  ["--ignore-working-copy", "file", "show", "-r", revision, sourcePath],
  { encoding: "utf8" },
);
const commit = execFileSync(
  "jj",
  [
    "--ignore-working-copy",
    "log",
    "--no-graph",
    "-r",
    revision,
    "-T",
    "commit_id",
  ],
  { encoding: "utf8" },
).trim();
const legacy = runInNewContext(
  `${source}\nDraft;`,
  {},
  { timeout: 1000 },
) as DraftEngine;
const board = makeBoard(GOLDEN_PLAYER_COUNT);
const golden = {
  source: {
    commit,
    path: sourcePath,
    sha256: createHash("sha256").update(source).digest("hex"),
  },
  playerCount: board.players.length,
  fixtureSha256: createHash("sha256")
    .update(JSON.stringify(board))
    .digest("hex"),
  scenarios: GOLDEN_SCENARIOS.map((scenario) =>
    traceDraft(legacy, board, scenario),
  ),
};
writeFileSync(
  new URL("./legacy-golden.json", import.meta.url),
  `${JSON.stringify(golden, null, 2)}\n`,
);
console.log(
  `Generated ${golden.scenarios.length} complete-draft golden traces from legacy commit ${commit}; ${board.players.length} synthetic players. No legacy source stored.`,
);
