/** Operator trigger only. Acquisition, modeling and native writes execute in Convex. */
import { parseArgs } from "node:util";
import { adminClient } from "./client";
import { internal } from "../../convex/_generated/api";

const { values } = parseArgs({
  options: {
    deployment: { type: "string" },
    "confirm-deployment": { type: "string" },
    from: { type: "string" },
    to: { type: "string" },
    status: { type: "boolean", default: false },
  },
});
const from = Number(values.from),
  to = Number(values.to ?? values.from);
if (
  !values.deployment ||
  !/^\d{4}$/.test(values.from ?? "") ||
  !/^\d{4}$/.test(values.to ?? values.from ?? "") ||
  from < 1920 ||
  to > new Date().getUTCFullYear() ||
  from > to
)
  throw new Error(
    "Usage: data:refresh --deployment <name> --from <year> [--to <year>] (--confirm-deployment <name> | --status)",
  );
if (!values.status && values["confirm-deployment"] !== values.deployment)
  throw new Error("Refreshing requires a matching --confirm-deployment");
const { client, type } = await adminClient(values.deployment);
console.log(
  `target: ${type}:${values.deployment}; seasons ${from}-${to}; ${values.status ? "read-only status" : "direct-source refresh"}`,
);
for (let season = from; season <= to; season++) {
  const result = values.status
    ? await client.query(internal.nflverse.storage.status, { season })
    : await client.action(internal.nflverse.refresh.refreshSeason, { season });
  console.log(JSON.stringify({ season, result }));
}
