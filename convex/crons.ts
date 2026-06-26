import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("release expired checkouts", { minutes: 15 }, internal.checkouts.sweepExpired, {});

export default crons;
