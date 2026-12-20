import { expect, test } from "vite-plus/test";
import {
  notificationFailureDetail,
  notificationFailureMessage,
} from "@/shared/notification-failure";
import type { NotificationFailure } from "@/shared/notification-failure";

test("each delivery failure reason ends with a step the Admin can take", () => {
  const discord: NotificationFailure[] = [
    { reason: "unreachable" },
    { reason: "rate-limited", status: 429 },
    { reason: "provider-error", status: 503 },
    { reason: "rejected", status: 404 },
  ];

  const email: NotificationFailure[] = [
    { reason: "email-not-configured" },
    { reason: "email-rejected" },
    { reason: "email-failed" },
    { reason: "email-bounced" },
    { reason: "email-complained" },
    { reason: "email-suppressed-bounce" },
    { reason: "email-suppressed-complaint" },
  ];

  expect(
    discord.map((failure) => notificationFailureMessage(failure, "discord", "delivery")),
  ).toEqual([
    "Discord could not be reached. Wait a few minutes, then send a test message.",
    "Discord is limiting messages (HTTP 429). Wait a few minutes, then send a test message.",
    "Discord had a problem (HTTP 503). Wait a few minutes, then send a test message.",
    "Discord refused the message (HTTP 404). Edit the notification to check its webhook URL.",
  ]);
  expect(email.map((failure) => notificationFailureMessage(failure, "email", "delivery"))).toEqual([
    "Email delivery is not configured. Ask the person who runs Huia to set it up.",
    "The email provider refused the email. Check the address, then send a test message.",
    "The email could not be delivered. Check the address, then send a test message.",
    "The email bounced. Edit the notification to correct the address.",
    "The recipient marked the email as spam. Edit the notification to use a different address.",
    "This address bounced before, so Huia no longer emails it. Edit the notification to use a different address.",
    "This address marked an earlier email as spam, so Huia no longer emails it. Edit the notification to use a different address.",
  ]);
});

test("a verification email failure points at resending the code, not a test message", () => {
  expect(notificationFailureMessage({ reason: "email-rejected" }, "email", "verification")).toBe(
    "The email provider refused the email. Check the address, then resend the code.",
  );
});

test("only a failure with provider text quotes it, naming the provider", () => {
  expect(
    notificationFailureDetail({ reason: "email-bounced", detail: "No such mailbox" }, "email"),
  ).toBe("The email provider said: No such mailbox");
  expect(notificationFailureDetail({ reason: "rejected", status: 400 }, "pushover")).toBeNull();
  expect(notificationFailureDetail({ reason: "unreachable" }, "discord")).toBeNull();
});
