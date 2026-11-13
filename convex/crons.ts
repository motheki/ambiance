import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
const crons = cronJobs();
crons.cron("refresh current football season", "17 10 * * *", internal.nflverse.refresh.daily, {});
export default crons;
