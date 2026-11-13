/** Operator entry point. Importing this module performs no auth or remote I/O. */
import { pathToFileURL } from "node:url";
import { adminClient } from "./client";
import { internal } from "../../convex/_generated/api";
import { HELP, parseOperatorArgs, runOperator } from "./operator";
import { OperatorError } from "./usage";

export async function main(args = process.argv.slice(2)) {
  const options = parseOperatorArgs(args);
  if (!options) {
    console.log(HELP);
    return;
  }
  await runOperator(options, {
    now: Date.now,
    emit: (value) => console.log(JSON.stringify(value)),
    connect: async (deployment) => {
      const { client, ...target } = await adminClient(deployment);
      return {
        ...target,
        refresh: (args) =>
          client.action(internal.nflverse.refresh.refreshSeason, args),
        status: (season) =>
          client.query(internal.nflverse.storage.status, { season }),
      };
    },
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(
      error instanceof OperatorError
        ? error.message
        : "OPERATOR_FAILED: no automatic retry; inspect target and usage",
    );
    process.exitCode = 1;
  });
}
