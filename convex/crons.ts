import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("release expired checkouts", { minutes: 15 }, internal.checkouts.sweepExpired, {});
crons.interval("delete stale uploads", { minutes: 30 }, internal.uploads.sweepStaleUploads, {});

export default crons;
