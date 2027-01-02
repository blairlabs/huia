import { appendAuditEntry, auditActor } from "@/convex/lib/auditLog";
import { ConvexError, v } from "convex/values";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import type { Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation, internalQuery } from "@/convex/_generated/server";
import type { ActionCtx, MutationCtx } from "@/convex/_generated/server";
import { memberAction, memberMutation, memberQuery, zMemberMutation } from "@/convex/lib/functions";
import {
  connectionFromNotification,
  isNotificationReadyToDeliver,
  notificationFingerprint,
} from "@/convex/notifications/notificationConnection";
import {
  createNotificationArgs,
  updateNotificationArgs,
  validateNotificationConnection,
  verifyNotificationEmailArgs,
} from "@/shared/notification-settings";
import type { NotificationConnectionInput } from "@/shared/notification-settings";
import { parseOrThrow, validationError } from "@/convex/lib/zodMutations";
import { sendAttemptIdSchema } from "@/shared/send-attempt-id";
import { sha256Hex } from "@/convex/lib/sha256";
import { MAX_NOTIFICATIONS_PER_ORG } from "@/convex/notifications/notificationLimits";
import { notificationsForOrg } from "@/convex/notifications/notificationDelivery";
import {
  applyEmailVerificationEvent,
  scheduleNotificationVerificationEmail,
} from "@/convex/notifications/emailVerification";
import { newVerificationCode } from "@/shared/verification-code";
import { recordNotificationOutcome, sendNotification } from "@/convex/notifications/delivery";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { emailBrandFor, emailBrandValidator } from "@/convex/lib/emailBrand";
import { notificationFailure } from "@/convex/notifications/notificationHttp";
import { notificationFailureMessage } from "@/shared/notification-failure";
import { storedFingerprint } from "@/convex/notifications/targets";
import {
  notificationTables,
  notificationTestSendOutcomeValidator,
} from "@/convex/tables/notifications";
import {
  EDITED_MEANWHILE_PAGE_MESSAGE,
  refuseIfEditedMeanwhile,
} from "@/convex/lib/editedMeanwhile";
import { casesHandled } from "@/shared/defects";
import {
  EMAIL_VERIFICATION_REJECTION_MESSAGES,
  emailVerificationValue,
  redactedEmailVerification,
  deriveEmailVerificationState,
  transitionEmailVerification,
} from "@/shared/notification-verification";
import {
  notificationDeliveryFields,
  deriveNotificationDeliveryState,
  transitionNotificationDelivery,
} from "@/shared/notification-delivery";

const NOTIFICATION_NOT_FOUND_MESSAGE =
  "Notification not found. Reload the page and check it still exists.";

function connectionOrThrow(input: NotificationConnectionInput) {
  const validation = validateNotificationConnection(input);

  if (!validation.ok) throw validationError([validation.field], validation.error);

  return validation.connection;
}

async function requireOrgNotification(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  notificationId: Id<"notifications">,
) {
  const notification = await ctx.db.get("notifications", notificationId);

  if (!notification || notification.orgId !== orgId) {
    throw new ConvexError(NOTIFICATION_NOT_FOUND_MESSAGE);
  }

  return notification;
}

function clientNotification(notification: Doc<"notifications">) {
  return {
    ...notification,
    verification: redactedEmailVerification(notification.verification),
  };
}

/** List the Organisation's Notifications with secret email Verification codes redacted. */
export const list = memberQuery({
  permission: "notifications:manage",
  args: {},
  handler: async (ctx) => {
    const notifications = await notificationsForOrg(ctx, ctx.org._id);

    return notifications.map(clientNotification);
  },
});

/** Create a Notification within the per-Organisation limit and schedule a verification email when using the email channel. */
export const create = zMemberMutation({
  permission: "notifications:manage",
  audit: { action: "Created notification", table: "notifications" },
  args: createNotificationArgs,
  handler: async (ctx, args) => {
    const { org } = ctx;
    const existing = await notificationsForOrg(ctx, org._id);

    if (existing.length >= MAX_NOTIFICATIONS_PER_ORG) {
      throw new ConvexError(
        `You can add up to ${MAX_NOTIFICATIONS_PER_ORG} notifications. Delete one before adding another.`,
      );
    }

    const connection = connectionOrThrow(args);
    const { enabledEvents } = args;
    const label = args.label || undefined;
    const now = Date.now();

    const verification =
      connection.channel === "email"
        ? emailVerificationValue(
            transitionEmailVerification(
              { kind: "awaiting-code" },
              { type: "address-changed", code: newVerificationCode(), now },
            ).state,
          )
        : { kind: "none" as const };

    const notificationId = await ctx.db.insert("notifications", {
      orgId: org._id,
      label,
      enabledEvents,
      connection,
      verification,
      updatedAt: now,
    });

    if (connection.channel === "email") {
      await scheduleNotificationVerificationEmail(ctx, notificationId);
    }

    return notificationId;
  },
});

function emailVerificationAfterUpdate(
  existing: Doc<"notifications">,
  keepsVerification: boolean,
  now: number,
) {
  if (keepsVerification) return existing.verification;

  return emailVerificationValue(
    transitionEmailVerification(deriveEmailVerificationState(existing, now), {
      type: "address-changed",
      code: newVerificationCode(),
      now,
    }).state,
  );
}

/** Replace a Notification's settings, resetting delivery health on connection changes and re-verifying only when an email address changes. */
export const update = zMemberMutation({
  permission: "notifications:manage",
  audit: { action: "Edited notification", table: "notifications" },
  args: updateNotificationArgs,
  handler: async (ctx, args) => {
    const { org } = ctx;
    const existing = await requireOrgNotification(ctx, org._id, args.notificationId);
    const connection = connectionOrThrow(args);
    const { enabledEvents } = args;
    const label = args.label || undefined;

    refuseIfEditedMeanwhile(
      { ...existing, ...existing.connection },
      args.opened,
      { label, enabledEvents, ...connection },
      EDITED_MEANWHILE_PAGE_MESSAGE,
    );

    const changed = storedFingerprint(existing) !== notificationFingerprint(connection);
    const now = Date.now();

    const keepsVerification =
      connection.channel === "email" &&
      existing.connection.channel === "email" &&
      existing.connection.address === connection.address;

    const health = deriveNotificationDeliveryState(existing);

    const delivery = changed
      ? transitionNotificationDelivery(health, { type: "connection-changed" })
      : health;

    const verification =
      connection.channel === "email"
        ? emailVerificationAfterUpdate(existing, keepsVerification, now)
        : { kind: "none" as const };

    await ctx.db.replace("notifications", existing._id, {
      orgId: org._id,
      label,
      enabledEvents,
      connection,
      verification,
      updatedAt: now,
      ...notificationDeliveryFields(delivery),
    });

    if (connection.channel === "email" && !keepsVerification) {
      await scheduleNotificationVerificationEmail(ctx, existing._id);
    }
  },
});

async function emailNotificationForAdmin(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  notificationId: Id<"notifications">,
) {
  const notification = await requireOrgNotification(ctx, orgId, notificationId);

  if (notification.connection.channel !== "email") {
    throw new ConvexError(
      "This notification does not use email. Reload the page to see its current settings.",
    );
  }

  return notification;
}

/** Submit a Verification code for an email Notification, recording an audit entry on verification or returning a user-facing rejection message. */
export const verifyEmail = zMemberMutation({
  permission: "notifications:manage",
  audit: false,
  args: verifyNotificationEmailArgs,
  handler: async (ctx, args) => {
    const notification = await emailNotificationForAdmin(ctx, ctx.org._id, args.notificationId);
    const now = Date.now();

    const transition = await applyEmailVerificationEvent(
      ctx,
      notification,
      { type: "code-entered", code: args.code, now },
      now,
    );

    if (transition.outcome === "rejected") {
      return {
        ok: false as const,
        error: EMAIL_VERIFICATION_REJECTION_MESSAGES[transition.reason],
      };
    }

    if (transition.outcome === "applied") {
      await appendAuditEntry(ctx, auditActor(ctx), "Verified notification email", [
        { id: notification._id, label: notification.label ?? "Email notification", changes: [] },
      ]);
    }

    return { ok: true as const };
  },
});

/** Issue a fresh Verification code for an unverified email Notification and schedule its verification email. */
export const resendEmailVerification = memberMutation({
  permission: "notifications:manage",
  audit: false,
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const notification = await emailNotificationForAdmin(ctx, ctx.org._id, args.notificationId);
    const now = Date.now();

    const transition = await applyEmailVerificationEvent(
      ctx,
      notification,
      { type: "code-resent", code: newVerificationCode(), now },
      now,
    );

    if (transition.outcome !== "applied") return;

    await scheduleNotificationVerificationEmail(ctx, notification._id);
  },
});

/** Delete a Notification belonging to the caller's Organisation. */
export const remove = memberMutation({
  permission: "notifications:manage",
  audit: { action: "Removed notification", table: "notifications" },
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const existing = await requireOrgNotification(ctx, ctx.org._id, args.notificationId);

    await ctx.db.delete("notifications", existing._id);
  },
});

const testTargetResultValidator = v.union(
  v.object({ kind: v.literal("not-found") }),
  v.object({ kind: v.literal("invalid-connection") }),
  v.object({
    kind: v.literal("ready"),
    notificationId: v.id("notifications"),
    connection: notificationTables.notifications.validator.fields.connection,
    brand: emailBrandValidator,
    fingerprint: v.string(),
    verified: v.boolean(),
  }),
);

/**
 * Load a Notification target with its validated connection, Branding, and verification readiness for sending a test message.
 *
 * @returns `ready` with the target, `not-found` when the Organisation or Notification is missing or belongs to another Organisation, or `invalid-connection` when the saved connection no longer parses.
 */
export const testTarget = internalQuery({
  args: { orgId: v.id("organizations"), notificationId: v.id("notifications") },
  returns: testTargetResultValidator,
  handler: async (ctx, args) => {
    const org = await ctx.db.get("organizations", args.orgId);

    if (!org) return { kind: "not-found" as const };
    const notification = await ctx.db.get("notifications", args.notificationId);

    if (!notification || notification.orgId !== org._id) return { kind: "not-found" as const };

    const connection = connectionFromNotification(notification);

    if (!connection) return { kind: "invalid-connection" as const };

    return {
      kind: "ready" as const,
      notificationId: notification._id,
      connection,
      brand: await emailBrandFor(ctx, org),
      fingerprint: notificationFingerprint(connection),
      verified: isNotificationReadyToDeliver(notification),
    };
  },
});

const TEST_SEND_LIMIT = 5;
const TEST_SEND_WINDOW_MS = 10 * 60 * 1000;
const TEST_SEND_TTL_MS = 60 * 60 * 1000;
const TEST_SEND_PRUNE_BATCH = 10;

const testSendClaimValidator = v.union(
  v.object({ kind: v.literal("claimed"), testSendId: v.id("notificationTestSends") }),
  v.object({ kind: v.literal("rate-limited") }),
  ...notificationTestSendOutcomeValidator.members,
);

/**
 * Claim a clicked test send by `testId` and connection digest within the user's rate limit, pruning test sends older than an hour. A `testId` already recorded for the Notification's connection spends no further rate-limit slot.
 *
 * @returns `claimed` with the new row when this `testId` is new for the Notification's connection, `rate-limited` when it is new but the user has no test sends left, otherwise its recorded outcome: `sending`, `delivered` or `failed`.
 */
export const claimTestSend = internalMutation({
  args: {
    userId: v.id("users"),
    notificationId: v.id("notifications"),
    testId: v.string(),
    connectionDigest: v.string(),
  },
  returns: testSendClaimValidator,
  handler: async (ctx, args) => {
    const now = Date.now();

    const expired = await ctx.db
      .query("notificationTestSends")
      .withIndex("by_created_at", (q) => q.lt("createdAt", now - TEST_SEND_TTL_MS))
      .take(TEST_SEND_PRUNE_BATCH);

    await Promise.all(expired.map((row) => ctx.db.delete("notificationTestSends", row._id)));

    const existing = await ctx.db
      .query("notificationTestSends")
      .withIndex("by_notification_test_id_and_connection", (q) =>
        q
          .eq("notificationId", args.notificationId)
          .eq("testId", args.testId)
          .eq("connectionDigest", args.connectionDigest),
      )
      .first();

    if (existing) return existing.outcome;

    const recentSends = await ctx.db
      .query("notificationTestSends")
      .withIndex("by_user_and_created_at", (q) =>
        q.eq("userId", args.userId).gt("createdAt", now - TEST_SEND_WINDOW_MS),
      )
      .take(TEST_SEND_LIMIT);

    if (recentSends.length >= TEST_SEND_LIMIT) return { kind: "rate-limited" as const };

    const testSendId = await ctx.db.insert("notificationTestSends", {
      userId: args.userId,
      notificationId: args.notificationId,
      testId: args.testId,
      connectionDigest: args.connectionDigest,
      outcome: { kind: "sending" },
      createdAt: now,
    });

    return { kind: "claimed" as const, testSendId };
  },
});

/** Failure returned when a test send is refused before it reaches the channel; `message` is shown to the member. */
class NotificationTestRefusedError extends Data.TaggedError("NotificationTestRefusedError")<{
  readonly operation: "startNotificationTest";
  readonly reason:
    | "NotFound"
    | "InvalidConnection"
    | "AddressUnverified"
    | "RateLimited"
    | "StillSending"
    | "AlreadyFailed";
  readonly notificationId: Id<"notifications">;
  readonly message: string;
}> {}

/**
 * Loads a test send's target and claims its `testId`.
 *
 * @returns The target and claimed test send, `null` when this test was already delivered, or `NotificationTestRefusedError` when the Notification cannot be tested, the member has sent too many tests, or this test is still sending or already failed.
 * @throws Dies with the rejection when a Convex query or mutation it runs rejects.
 */
const startNotificationTest = Effect.fn("startNotificationTest")(function* (
  ctx: ActionCtx,
  args: {
    orgId: Id<"organizations">;
    userId: Id<"users">;
    notificationId: Id<"notifications">;
    testId: string;
  },
) {
  const refused = (reason: NotificationTestRefusedError["reason"], message: string) =>
    Effect.fail(
      new NotificationTestRefusedError({
        operation: "startNotificationTest",
        reason,
        notificationId: args.notificationId,
        message,
      }),
    );

  const target: Infer<typeof testTargetResultValidator> = yield* Effect.promise(() =>
    ctx.runQuery(internal.notifications.manage.testTarget, {
      orgId: args.orgId,
      notificationId: args.notificationId,
    }),
  );

  switch (target.kind) {
    case "not-found":
      return yield* refused("NotFound", NOTIFICATION_NOT_FOUND_MESSAGE);
    case "invalid-connection":
      return yield* refused(
        "InvalidConnection",
        "The saved notification connection is invalid. Save it again.",
      );
    case "ready":
      break;
    default:
      return casesHandled(target, "Unknown notification test target");
  }

  if (!target.verified) {
    return yield* refused(
      "AddressUnverified",
      "Verify the email address before sending a test message",
    );
  }

  const connectionDigest = yield* Effect.promise(() => sha256Hex(target.fingerprint));

  const claim: Infer<typeof testSendClaimValidator> = yield* Effect.promise(() =>
    ctx.runMutation(internal.notifications.manage.claimTestSend, {
      userId: args.userId,
      notificationId: target.notificationId,
      testId: args.testId,
      connectionDigest,
    }),
  );

  switch (claim.kind) {
    case "claimed":
      return { target, testSendId: claim.testSendId };
    case "rate-limited":
      return yield* refused(
        "RateLimited",
        "You've sent too many test messages. Try again in a few minutes.",
      );
    case "sending":
      return yield* refused(
        "StillSending",
        "The test message is still sending. Check the destination in a moment.",
      );
    case "delivered":
      return null;
    case "failed":
      return yield* refused(
        "AlreadyFailed",
        notificationFailureMessage(claim.failure, target.connection.channel, "delivery"),
      );
    default:
      return casesHandled(claim, "Unknown notification test send claim");
  }
});

/**
 * Send a test message to a verified Notification, recording delivery health and failing if the send fails. A retry with the same `testId` replays the first outcome instead of messaging the destination again. The email seed uses the claim's id, so a retry to a changed address is a new email rather than a dedupe of the old one.
 *
 * @throws {ConvexError} When the Notification is missing, its saved connection is invalid, its email address is unverified, the member has sent too many new tests in ten minutes, the send fails, or the same test is still sending.
 */
export const sendTest = memberAction({
  permission: "notifications:manage",
  args: { notificationId: v.id("notifications"), testId: v.string() },
  handler: async (ctx, args): Promise<void> => {
    const testId = parseOrThrow(sendAttemptIdSchema, args.testId);

    const started = await runConvexAction(
      startNotificationTest(ctx, {
        orgId: ctx.org._id,
        userId: ctx.user._id,
        notificationId: args.notificationId,
        testId,
      }).pipe(Effect.catch((cause) => Effect.succeed(new ConvexError(cause.message)))),
      casesHandled,
    );

    if (!started) return;

    const { target } = started;

    await runConvexAction(
      sendNotification(
        ctx,
        target,
        { kind: "test" },
        {
          seed: {
            purpose: "notification-test",
            notificationId: target.notificationId,
            testId: started.testSendId,
          },
        },
        { kind: "once" },
      ).pipe(
        recordNotificationOutcome(ctx, {
          notificationId: target.notificationId,
          fingerprint: target.fingerprint,
          testSendId: started.testSendId,
        }),
      ),
      (error) =>
        new ConvexError(
          notificationFailureMessage(
            notificationFailure(error),
            target.connection.channel,
            "delivery",
          ),
        ),
    );
  },
});
