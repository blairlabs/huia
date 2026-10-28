import { cronJobs } from "convex/server";
import { components, internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

const crons = cronJobs();

// The Resend component keeps every email (including its HTML) until cleaned
// up. Delivery outcomes we care about are already copied onto campaign
// deliveries well within this window.
const RESEND_EMAIL_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export const cleanupResendEmails = internalMutation({
  args: {},
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, components.resend.lib.cleanupOldEmails, {
      olderThan: RESEND_EMAIL_RETENTION_MS,
    });
    await ctx.scheduler.runAfter(0, components.resend.lib.cleanupAbandonedEmails, {
      olderThan: RESEND_EMAIL_RETENTION_MS,
    });
  },
});

crons.interval("release expired checkouts", { minutes: 15 }, internal.checkouts.sweepExpired, {});

crons.interval("delete stale uploads", { minutes: 30 }, internal.uploads.sweepStaleUploads, {});

crons.interval(
  "reconcile queued campaign deliveries",
  { minutes: 15 },
  internal.communicationsDispatch.reconcileQueuedDeliveries,
  {},
);

crons.interval(
  "recover stalled campaigns",
  { minutes: 15 },
  internal.communicationsDispatch.recoverStalledCampaigns,
  {},
);

crons.interval("clean up sent email records", { hours: 6 }, internal.crons.cleanupResendEmails, {});

export default crons;
