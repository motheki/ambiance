import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
// UTC, one current NFL season only. The action is inert without explicit policy
// and shares the source-checkpoint/atomic-publication path with manual imports.
crons.cron(
  "daily football source check",
  "0 12 * * *",
  internal.nflverse.refresh.daily,
  {},
);
export default crons;
