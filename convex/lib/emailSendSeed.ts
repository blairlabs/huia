import { v, type Infer } from "convex/values";

export const confirmationResendReservationValidator = v.object({
  resendId: v.id("confirmationResends"),
  resendNumber: v.number(),
});

export type ConfirmationResendReservation = Infer<typeof confirmationResendReservationValidator>;

const notificationSeedValidator = v.object({
  purpose: v.literal("notification"),
  notificationId: v.id("notifications"),
  deliveryId: v.string(),
});

const notificationTestSeedValidator = v.object({
  purpose: v.literal("notification-test"),
  notificationId: v.id("notifications"),
  testId: v.string(),
});

export const notificationDeliverySeedValidator = v.union(
  notificationSeedValidator,
  notificationTestSeedValidator,
);

export type NotificationDeliverySeed = Infer<typeof notificationDeliverySeedValidator>;

const notificationVerificationSeedValidator = v.object({
  purpose: v.literal("notification-verification"),
  notificationId: v.id("notifications"),
  code: v.string(),
  expiresAt: v.number(),
});

const emailSendSeedValidator = v.union(
  v.object({
    purpose: v.literal("checkout-refund"),
    checkoutId: v.id("checkoutSessions"),
    outcome: v.union(v.literal("refunded"), v.literal("refund_failed")),
  }),
  v.object({
    purpose: v.literal("ticket-validity"),
    ticketId: v.id("tickets"),
    transitionId: v.string(),
  }),
  v.object({ purpose: v.literal("confirmation"), ticketId: v.id("tickets") }),
  confirmationResendReservationValidator.extend({ purpose: v.literal("confirmation-resend") }),
  v.object({ purpose: v.literal("campaign-delivery"), deliveryId: v.id("emailDeliveries") }),
  v.object({
    purpose: v.literal("campaign-test"),
    eventId: v.id("events"),
    userId: v.id("users"),
    testId: v.string(),
  }),
  v.object({
    purpose: v.literal("verification-code"),
    verificationCodeId: v.id("verificationCodes"),
  }),
  v.object({
    purpose: v.literal("waitlist-open"),
    entryId: v.id("waitlistEntries"),
    notificationQueuedAt: v.number(),
  }),
  notificationSeedValidator,
  notificationTestSeedValidator,
  notificationVerificationSeedValidator,
);

export type EmailSendSeed = Infer<typeof emailSendSeedValidator>;

export type NotificationEmailSeed = Extract<
  EmailSendSeed,
  { purpose: "notification" | "notification-test" | "notification-verification" }
>;

export function emailIdempotencyKey(seed: EmailSendSeed): string {
  switch (seed.purpose) {
    case "checkout-refund":
      return `checkout-refund:${seed.checkoutId}:${seed.outcome}`;
    case "ticket-validity":
      return `ticket-validity:${seed.ticketId}:${seed.transitionId}`;
    case "confirmation":
      return `confirmation:${seed.ticketId}`;
    case "confirmation-resend":
      return `confirmation-resend:${seed.resendId}:${seed.resendNumber}`;
    case "campaign-delivery":
      return `campaign-delivery:${seed.deliveryId}`;
    case "campaign-test":
      return `campaign-test:${seed.eventId}:${seed.userId}:${seed.testId}`;
    case "verification-code":
      return `verification-code:${seed.verificationCodeId}`;
    case "waitlist-open":
      return `waitlist-open:${seed.entryId}:${seed.notificationQueuedAt}`;
    case "notification":
      return `notification-email:${seed.notificationId}:${seed.deliveryId}`;
    case "notification-test":
      return `notification-test:${seed.notificationId}:${seed.testId}`;
    case "notification-verification":
      return `notification-verification:${seed.notificationId}:${seed.code}:${seed.expiresAt}`;
    default: {
      seed satisfies never;
      throw new Error("Unknown email send seed purpose");
    }
  }
}
