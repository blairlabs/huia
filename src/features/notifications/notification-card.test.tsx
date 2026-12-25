import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { asId } from "@/shared/ids";
import {
  NotificationFailureAlert,
  NotificationVerificationStatus,
} from "@/features/notifications/notification-card";
import type { NotificationRecord } from "@/features/notifications/notification-types";

test("a failure shows its next step and the provider's own text on a second line", () => {
  const markup = renderToStaticMarkup(
    <NotificationFailureAlert
      title="Last delivery failed."
      failure={{ reason: "rejected", status: 400, detail: "user key is invalid" }}
      channel="pushover"
      context="delivery"
    />,
  );

  expect(markup).toContain(
    "Last delivery failed. Pushover refused the message (HTTP 400). Edit the notification to check its user key and application token.",
  );
  expect(markup).toContain("Pushover said: user key is invalid");
});

test("a legacy verification failure without a recorded reason shows the title and a generic next step", () => {
  const markup = renderToStaticMarkup(
    <NotificationFailureAlert
      title="Could not send the verification email."
      failure={null}
      channel="email"
      context="verification"
    />,
  );

  expect(markup).toContain("Could not send the verification email.");
  expect(markup).toContain("Resend the code.");
  expect(markup).not.toContain("said:");
});

const ADDRESS = "alerts@example.org";

function emailNotification(verification: NotificationRecord["verification"]): NotificationRecord {
  return {
    _id: asId<"notifications">("notification-1"),
    _creationTime: 0,
    orgId: asId<"organizations">("org-1"),
    enabledEvents: ["registration.created"],
    connection: { channel: "email", address: ADDRESS },
    verification,
    updatedAt: 0,
  };
}

function verificationStatusMarkup(verification: NotificationRecord["verification"]): string {
  return renderToStaticMarkup(
    <NotificationVerificationStatus notification={emailNotification(verification)} />,
  );
}

test("an email awaiting its code asks the admin to verify the address", () => {
  expect(verificationStatusMarkup({ kind: "none" })).toContain(
    `Verify ${ADDRESS} before notifications are delivered.`,
  );
  expect(
    verificationStatusMarkup({
      kind: "code-sent",
      expiresAt: Date.now() + 60_000,
      sentAt: Date.now(),
      attempts: 0,
    }),
  ).toContain(`Verify ${ADDRESS} before notifications are delivered.`);
});

test("an email whose code has expired says so and asks for a new code", () => {
  const markup = verificationStatusMarkup({
    kind: "code-sent",
    expiresAt: Date.now() - 1,
    sentAt: Date.now() - 60_000,
    attempts: 0,
  });

  expect(markup).toContain(`The verification code sent to ${ADDRESS} has expired. Send a new one.`);
  expect(markup).not.toContain("before notifications are delivered");
});

test("an email locked out by wrong codes says so and asks for a new code", () => {
  const markup = verificationStatusMarkup({ kind: "locked-out" });

  expect(markup).toContain(
    `Too many incorrect codes were entered for ${ADDRESS}. Send a new code.`,
  );
  expect(markup).not.toContain("before notifications are delivered");
});

test("an email whose verification email failed shows the failure and its next step", () => {
  expect(
    verificationStatusMarkup({
      kind: "send-failed",
      expiresAt: Date.now() + 60_000,
      attempts: 0,
      failure: { reason: "email-not-configured" },
    }),
  ).toContain("Could not send the verification email.");
});

test("a verified email shows no verification status", () => {
  expect(verificationStatusMarkup({ kind: "verified", verifiedAt: 0 })).toBe("");
});
