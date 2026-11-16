import { expect, test } from "vite-plus/test";
import { renderBroadcastEmail } from "@/convex/communications/emails/broadcast";
import { renderCheckoutRefundEmail } from "@/convex/communications/emails/checkoutRefund";
import { renderTicketValidityEmail } from "@/convex/communications/emails/ticketValidity";
import { renderConfirmationEmail } from "@/convex/communications/emails/confirmation";
import {
  renderNotificationEmail,
  renderNotificationTestEmail,
  renderNotificationVerificationEmail,
} from "@/convex/communications/emails/notification";
import { renderWaitlistOpenEmail } from "@/convex/communications/emails/waitlistOpen";
import { emailDesignTokens } from "@/convex/communications/emails/emailTheme";

const BRAND = { name: "Test Organisation" };

function expectButtonWithFallbackLink(html: string, url: string) {
  const href = `href="${url.replaceAll("&", "&amp;")}"`;

  expect(html.split(href)).toHaveLength(3);
  expect(html).toContain("If the button doesn&#x27;t work, copy this link:");
}

function rgb(hex: string): string {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));

  return `rgb(${channels.join(",")})`;
}

function expectSharedShell(html: string) {
  expect(html).not.toContain("class=");
  expect(html).toContain("max-width:480px");
  expect(html).toContain(`background-color:${rgb(emailDesignTokens.colors.muted)}`);
  expect(html).toContain(`color:${rgb(emailDesignTokens.colors.foreground)}`);
}

test("the confirmation email links its button and fallback to the ticket", async () => {
  const ticketUrl = "https://lectern.test/t/token";

  const html = await renderConfirmationEmail({
    attendeeName: "Ada",
    eventName: "Test Event",
    orgName: "Test Organisation",
    refundPolicyUrl: "https://lectern.test/refunds",
    ticketUrl,
  });

  expectSharedShell(html);
  expectButtonWithFallbackLink(html, ticketUrl);
  expect(html).toContain('href="https://lectern.test/refunds"');
});

test("the waitlist open email links its fallback instead of printing the URL", async () => {
  const registrationUrl = "https://lectern.test/events/test-event/register";

  const html = await renderWaitlistOpenEmail({
    reason: "registration-opened",
    recipientName: "Ada",
    eventName: "Test Event",
    orgName: "Test Organisation",
    registrationUrl,
  });

  expectSharedShell(html);
  expectButtonWithFallbackLink(html, registrationUrl);
  expect(html).toContain("Register now");
});

test("the spot opened email says the first person to register gets the spot", async () => {
  const registrationUrl = "https://lectern.test/events/test-event/register";

  const html = await renderWaitlistOpenEmail({
    reason: "spot-opened",
    recipientName: "Ada",
    eventName: "Test Event",
    orgName: "Test Organisation",
    registrationUrl,
  });

  expectSharedShell(html);
  expectButtonWithFallbackLink(html, registrationUrl);
  expect(html).toContain("A spot has opened");
  expect(html).toContain("Spots go to whoever registers first.");
});

test("the campaign email ends with why the person is receiving it", async () => {
  const html = await renderBroadcastEmail({
    subject: "Hello",
    bodyText: "First line\nSecond line\n\nNext paragraph",
    orgName: "Test Organisation",
    eventName: "Test Event",
  });

  expectSharedShell(html);
  expect(html).toContain("<hr");
  expect(html).toMatch(/registered for (?:<!-- -->)?Test Event(?:<!-- -->)? with/u);
});

test("a notification email links its button and fallback to the dashboard", async () => {
  const url = "https://lectern.test/dashboard?event=1&tab=registrations";

  const email = await renderNotificationEmail(BRAND, {
    title: "New registration",
    person: "Bea Tane",
    summary: "registered.",
    fields: [{ label: "Event", value: "Test Event", inline: false }],
    url,
    timestamp: 0,
  });

  expect(email.subject).toBe("Test Organisation: New registration");
  expectSharedShell(email.html);
  expectButtonWithFallbackLink(email.html, url);
  expect(email.html).toContain("Bea Tane registered.");
  expect(email.html).toContain(
    "You&#x27;re receiving this because email notifications are on for Test Organisation.",
  );
});

test("the notification test and verification emails carry their footers", async () => {
  const testEmail = await renderNotificationTestEmail(BRAND);

  const verification = await renderNotificationVerificationEmail({
    brand: BRAND,
    address: "organiser@example.com",
    code: "123456",
    expiresInMinutes: 30,
  });

  expectSharedShell(testEmail.html);
  expectSharedShell(verification.html);
  expect(testEmail.html).toContain("Email is connected to Test Organisation.");
  expect(testEmail.html).toContain("email notifications are on for Test Organisation.");
  expect(verification.subject).toBe("Test Organisation: Verify your email");
  expect(verification.html).toContain("123456");
  expect(verification.html).toContain("The code expires in 30 minutes.");
  expect(verification.html).toContain(
    "this address was added to notifications for Test Organisation.",
  );
});

test("void Ticket messages never claim entry is valid", async () => {
  const message = await renderTicketValidityEmail({
    attendeeName: "Buyer",
    eventName: "Workshop",
    orgName: "Club",
    contactEmail: "help@example.com",
    ticketUrl: "https://lectern.test/t/token",
    status: "void",
  });

  expect(message.subject).toBe("Ticket void: Workshop");
  expect(message.html).toContain("no longer permits entry");
  expect(message.html).not.toContain("Show this code");
});

test("refund-failure email requests help rather than promising a refund", async () => {
  const message = await renderCheckoutRefundEmail({
    attendeeName: "Buyer",
    eventName: "Deleted Workshop",
    orgName: "Club",
    contactEmail: "help@example.com",
    outcome: "refund_failed",
  });

  expect(message.subject).toContain("refund needs attention");
  expect(message.html).toContain("help@example.com");
  expect(message.html).not.toContain("5–10 days");
});
