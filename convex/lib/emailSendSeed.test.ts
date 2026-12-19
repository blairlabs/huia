import { expect, test } from "vite-plus/test";
import type { Id, TableNames } from "@/convex/_generated/dataModel";
import { emailIdempotencyKey } from "@/convex/lib/emailSendSeed";
import type { EmailSendSeed } from "@/convex/lib/emailSendSeed";

function id<Table extends TableNames>(value: string): Id<Table> {
  // SAFETY: Id is a branded string; the key builder only reads the id as text.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Id is a branded string; the key builder only reads the id as text.
  return value as Id<Table>;
}

const notificationId = id<"notifications">("notification_a");

test("every kind of send gets its own key", () => {
  const seeds: EmailSendSeed[] = [
    { purpose: "confirmation", ticketId: id<"tickets">("ticket_a") },
    {
      purpose: "confirmation-resend",
      resendId: id<"confirmationResends">("resend_a"),
      resendNumber: 1,
    },
    {
      purpose: "confirmation-resend",
      resendId: id<"confirmationResends">("resend_a"),
      resendNumber: 2,
    },
    { purpose: "campaign-delivery", deliveryId: id<"emailDeliveries">("delivery_a") },
    {
      purpose: "verification-code",
      verificationCodeId: id<"verificationCodes">("verification_code_a"),
    },
    {
      purpose: "waitlist-open",
      entryId: id<"waitlistEntries">("entry_a"),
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

test("a raw string is not a send seed", () => {
  // @ts-expect-error -- a key must be built from a seed, never passed as a string
  const seed: EmailSendSeed = "confirmation:ana@example.com";

  expect(seed).toBeTypeOf("string");
});
