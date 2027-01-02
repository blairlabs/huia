import { expect, test } from "vite-plus/test";
import { asId } from "@/shared/ids";
import { emailIdempotencyKey } from "@/convex/lib/emailSendSeed";
import type { EmailSendSeed } from "@/convex/lib/emailSendSeed";

const notificationId = asId<"notifications">("notification_a");

test("every kind of send gets its own key", () => {
  const seeds: EmailSendSeed[] = [
    { purpose: "confirmation", ticketId: asId<"tickets">("ticket_a"), recipientHash: "hash_a" },
    { purpose: "confirmation", ticketId: asId<"tickets">("ticket_a"), recipientHash: "hash_b" },
    {
      purpose: "confirmation-resend",
      resendId: asId<"confirmationResends">("resend_a"),
      resendNumber: 1,
    },
    {
      purpose: "confirmation-resend",
      resendId: asId<"confirmationResends">("resend_a"),
      resendNumber: 2,
    },
    { purpose: "campaign-delivery", deliveryId: asId<"emailDeliveries">("delivery_a") },
    {
      purpose: "verification-code",
      verificationCodeId: asId<"verificationCodes">("verification_code_a"),
    },
    {
      purpose: "waitlist-open",
      entryId: asId<"waitlistEntries">("entry_a"),
      notificationQueuedAt: 1,
    },
    { purpose: "notification", notificationId, deliveryId: "uuid_a" },
    { purpose: "notification", notificationId, deliveryId: "uuid_b" },
    { purpose: "notification-test", notificationId, testId: "uuid_a" },
    { purpose: "notification-verification", notificationId, code: "123456", expiresAt: 1 },
    { purpose: "notification-verification", notificationId, code: "123456", expiresAt: 2 },
  ];

  const keys = seeds.map(emailIdempotencyKey);

  expect(new Set(keys).size).toBe(seeds.length);
});
