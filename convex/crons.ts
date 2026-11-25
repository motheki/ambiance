import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
// One current NFL season only. The action is inert without explicit policy and
// shares the source-checkpoint/atomic-publication path with manual imports. An
// hourly probe is a handful of header requests and one ESPN scoreboard read; it
// publishes only when a release asset or a final score has changed.
crons.cron("current football source check", "5 * * * *", internal.nflverse.refresh.daily, {});
// Current college football season. Inert until an operator has imported a
// season, and a no-op (no writes) while the modeled season is unchanged.
crons.cron("daily college football refresh", "30 11 * * *", internal.cfb.ingest.daily, {});
export default crons;
