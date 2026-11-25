import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
// One current NFL season only. The action is inert without explicit policy and
// shares the source-checkpoint/atomic-publication path with manual imports. An
// hourly probe is a handful of header requests and one ESPN scoreboard read; it
// publishes only when a release asset or a final score has changed.
// The minute matters: NFLverse republishes its schedule release at about :05,
// :15, :35 and :45, landing some 80 seconds later, and a refresh that straddles
// an upload is refused by its own revision check. :50 is clear of all of them.
crons.cron("current football source check", "50 * * * *", internal.nflverse.refresh.daily, {});
// Current college football season. Inert until an operator has imported a
// season, and a no-op (no writes) while the modeled season is unchanged.
crons.cron("daily college football refresh", "30 11 * * *", internal.cfb.ingest.daily, {});
// College recruiting classes (the current and the just-signed class). Rankings
// move daily at most; one read a day keeps the snapshot current.
crons.cron("daily college recruiting refresh", "45 11 * * *", internal.cfb.recruiting.daily, {});
export default crons;
