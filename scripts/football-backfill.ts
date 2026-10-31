#!/usr/bin/env bun
/** Same safety gate as import-nfl; bounded one-batch backfill, never an unbounded loop. */
import { main } from "./import-nfl";
const args = process.argv.slice(2);
if (!args.includes("--from")) args.push("--from", "1922");
if (!args.includes("--to"))
  args.push("--to", String(new Date().getUTCFullYear() - 2));
if (!args.includes("--resume")) args.push("--resume");
main(args).catch(() => {
  console.error(
    "Football backfill failed; check the persisted checkpoint before retrying.",
  );
  process.exitCode = 1;
});
