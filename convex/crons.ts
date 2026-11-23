import { cronJobs } from "convex/server";
import { components, internal } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";

const crons = cronJobs();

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

crons.interval(
  "release expired checkouts",
  { minutes: 15 },
  internal.checkouts.lifecycle.sweepExpired,
  {},
);

crons.interval("delete stale uploads", { minutes: 30 }, internal.uploads.sweepStaleUploads, {});

crons.interval(
  "reconcile queued campaign deliveries",
  { minutes: 15 },
  internal.communications.campaignDispatch.reconcileQueuedDeliveries,
  {},
);

crons.interval(
  "recover stalled campaigns",
  { minutes: 15 },
  internal.communications.campaignDispatch.recoverStalledCampaigns,
  {},
);

crons.interval(
  "delete expired verification codes and spam-check challenges",
  { minutes: 15 },
  internal.verificationCodes.sweepExpired,
  {},
);

crons.interval("clean up sent email records", { hours: 6 }, internal.crons.cleanupResendEmails, {});

crons.interval(
  "delete expired audit operations",
  { hours: 6 },
  internal.auditLog.sweepExpiredOperations,
  {},
);

export default crons;
