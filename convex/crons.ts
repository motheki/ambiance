import { cronJobs } from "convex/server";

const crons = cronJobs();
// Automatic refresh remains paused to protect free-tier headroom.
// Use the budget-checked operator CLI for explicitly approved publications.
export default crons;
