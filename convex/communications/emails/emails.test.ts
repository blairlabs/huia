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
import {
  renderVerificationCodeEmail,
  verificationCodeEmailSubject,
} from "@/convex/communications/emails/verificationCode";
import { renderWaitlistOpenEmail } from "@/convex/communications/emails/waitlistOpen";
import {
  emailButtonForeground,
  emailDesignTokens,
} from "@/convex/communications/emails/emailTheme";
import type { EmailBrand } from "@/convex/lib/emailBrand";
import type { RichTextContent } from "@/convex/lib/richText";
import { contrastRatio } from "@/shared/color";
import { ACCENT_DARK_FOREGROUND, ACCENT_LIGHT_FOREGROUND } from "@/shared/design-colors";

const BRAND: EmailBrand = { name: "Test Organisation" };

function expectButtonWithFallbackLink(html: string, url: string) {
  const href = `href="${url.replaceAll("&", "&amp;")}"`;

  expect(html.split(href)).toHaveLength(3);
  expect(html).toContain("If the button doesn&#x27;t work, copy this link:");
}

function rgb(hex: string): string {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));

  return `rgb(${channels.join(",")})`;
}

function expectSharedShell(html: string, accentHex: string = emailDesignTokens.colors.primary) {
  expect(html).not.toContain("class=");
  expect(html).toContain("max-width:480px");
  expect(html).toContain(`background-color:${rgb(emailDesignTokens.colors.muted)}`);
  expect(html).toContain(`background-color:${rgb(emailDesignTokens.colors.background)}`);
  expect(html).toContain(`background-color:${rgb(accentHex)}`);
  expect(html).toContain(`color:${rgb(emailDesignTokens.colors.foreground)}`);
}

test("the confirmation email links its button and fallback to the ticket", async () => {
  const ticketUrl = "https://huia.test/t/token";

  const html = await renderConfirmationEmail({
    attendeeName: "Ada",
    eventName: "Test Event",
    brand: BRAND,
    refundPolicyUrl: "https://huia.test/refunds",
    ticketUrl,
    calendarLinks: null,
  });

  expectSharedShell(html);
  expectButtonWithFallbackLink(html, ticketUrl);
  expect(html).toContain('href="https://huia.test/refunds"');
  expect(html).not.toContain("Google Calendar");
});

test("the confirmation email links a Stripe receipt when payment exists", async () => {
  const html = await renderConfirmationEmail({
    attendeeName: "Ada",
    eventName: "Test Event",
    brand: BRAND,
    refundPolicyUrl: null,
    ticketUrl: "https://huia.test/t/token",
    calendarLinks: null,
    receiptUrl: "https://pay.stripe.com/receipts/test",
  });

  expect(html).toContain("View your payment receipt");
  expect(html).toContain('href="https://pay.stripe.com/receipts/test"');
});

test("the confirmation email links a dated ticket to Google Calendar and Outlook", async () => {
  const html = await renderConfirmationEmail({
    attendeeName: "Ada",
    eventName: "Test Event",
    brand: BRAND,
    refundPolicyUrl: null,
    ticketUrl: "https://huia.test/t/token",
    calendarLinks: {
      google: "https://calendar.google.com/calendar/render?action=TEMPLATE",
      outlook:
        "https://outlook.live.com/calendar/0/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent",
    },
  });

  expect(html).toContain('href="https://calendar.google.com/calendar/render?action=TEMPLATE"');
  expect(html).toContain(
    'href="https://outlook.live.com/calendar/0/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&amp;rru=addevent"',
  );
});

test("the waitlist open email links its fallback instead of printing the URL", async () => {
  const registrationUrl = "https://huia.test/events/test-event/register";

  const html = await renderWaitlistOpenEmail({
    reason: "registration-opened",
    recipientName: "Ada",
    eventName: "Test Event",
    brand: BRAND,
    registrationUrl,
  });

  expectSharedShell(html);
  expectButtonWithFallbackLink(html, registrationUrl);
  expect(html).toContain("Register now");
});

test("the spot opened email says the first person to register gets the spot", async () => {
  const registrationUrl = "https://huia.test/events/test-event/register";

  const html = await renderWaitlistOpenEmail({
    reason: "spot-opened",
    recipientName: "Ada",
    eventName: "Test Event",
    brand: BRAND,
    registrationUrl,
  });

  expectSharedShell(html);
  expectButtonWithFallbackLink(html, registrationUrl);
  expect(html).toContain("A spot has opened");
  expect(html).toContain("Spots go to whoever registers first.");
});

test("the verification code email carries the branded shell", async () => {
  const html = await renderVerificationCodeEmail({
    code: "654321",
    eventName: "Test Event",
    brand: { ...BRAND, accentColor: "#0e7490", logoUrl: "https://cdn.huia.test/logo.png" },
    expiresInMinutes: 10,
  });

  expectSharedShell(html, "#0e7490");
  expect(verificationCodeEmailSubject("654321", "Test Event")).toBe(
    "654321 is your verification code for Test Event",
  );
  expect(html).toContain("Your verification code");
  expect(html).toContain("654321");
  expect(html).toContain('src="https://cdn.huia.test/logo.png"');
});

test("the campaign email renders rich text, interpolates text variables, and guards links", async () => {
  const body: RichTextContent = {
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Hello {{ name }}" }],
      },
      {
        type: "heading",
        attrs: { level: 3 },
        content: [{ type: "text", text: "Details" }],
      },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Bring your ", marks: [{ type: "bold" }] },
          { type: "text", text: "ticket", marks: [{ type: "italic" }] },
          { type: "hardBreak" },
          {
            type: "text",
            text: "Open map",
            marks: [{ type: "link", attrs: { href: "https://maps.example.com/?q={{name}}" } }],
          },
          { type: "text", text: " or " },
          {
            type: "text",
            text: "relative link",
            marks: [{ type: "link", attrs: { href: "/events/local" } }],
          },
          { type: "text", text: " or " },
          {
            type: "text",
            text: "bad link",
            marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
          },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "Dietary: {{ dietary }}" }] },
            ],
          },
        ],
      },
      {
        type: "orderedList",
        attrs: { start: 2 },
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Second step" }] }],
          },
        ],
      },
    ],
  };

  const html = await renderBroadcastEmail({
    subject: "Hello",
    body,
    vars: { name: "Ada", dietary: "Vegan" },
    brand: BRAND,
    eventName: "Test Event",
  });

  expectSharedShell(html);
  expect(html).toContain("<h2");
  expect(html).toContain("Hello Ada");
  expect(html).toContain("<h3");
  expect(html).toContain("<strong>Bring your </strong>");
  expect(html).toContain("<em>ticket</em>");
  expect(html).toContain("<br/>");
  expect(html).toContain('href="https://maps.example.com/?q={{name}}"');
  expect(html).not.toContain('href="https://maps.example.com/?q=Ada"');
  expect(html).not.toContain('href="/events/local"');
  expect(html).toContain("relative link");
  expect(html).not.toContain("javascript:");
  expect(html).toContain("bad link");
  expect(html).toContain("<ul");
  expect(html).toContain("Dietary: Vegan");
  expect(html).toContain('<ol start="2"');
  expect(html).toContain("Second step");
  expect(html).toContain("<hr");
  expect(html).toMatch(/registered for (?:<!-- -->)?Test Event(?:<!-- -->)? with/u);
});

test("brand header shows logo alone, falls back to icon plus name, then name alone", async () => {
  const body: RichTextContent = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Update" }] }],
  };

  const withLogo = await renderBroadcastEmail({
    subject: "Update",
    body,
    vars: {},
    brand: {
      name: "Harbour Club",
      logoUrl: "https://cdn.huia.test/logo.png",
      iconUrl: "https://cdn.huia.test/icon.png",
    },
    eventName: "Meetup",
  });

  expect(withLogo).toContain('src="https://cdn.huia.test/logo.png"');
  expect(withLogo).toContain('alt="Harbour Club"');
  expect(withLogo).toContain('height="36"');
  expect(withLogo).not.toContain('src="https://cdn.huia.test/icon.png"');

  const withIconOnly = await renderBroadcastEmail({
    subject: "Update",
    body,
    vars: {},
    brand: {
      name: "Harbour Club",
      logoUrl: null,
      iconUrl: "https://cdn.huia.test/icon.png",
    },
    eventName: "Meetup",
  });

  expect(withIconOnly).toContain('src="https://cdn.huia.test/icon.png"');
  expect(withIconOnly).toContain("Harbour Club");

  const withNameOnly = await renderBroadcastEmail({
    subject: "Update",
    body,
    vars: {},
    brand: { name: "Harbour Club", logoUrl: null, iconUrl: null },
    eventName: "Meetup",
  });

  expect(withNameOnly).not.toContain("<img");
  expect(withNameOnly).toContain("Harbour Club");
});

test("accent colour sets the top bar and button contrast text", async () => {
  const darkAccentHtml = await renderConfirmationEmail({
    attendeeName: "Ada",
    eventName: "Test Event",
    brand: { name: "Teal Club", accentColor: "#0e7490" },
    refundPolicyUrl: null,
    ticketUrl: "https://huia.test/t/token",
    calendarLinks: null,
  });

  expectSharedShell(darkAccentHtml, "#0e7490");
  expect(darkAccentHtml).toContain(`color:${rgb(ACCENT_LIGHT_FOREGROUND)}`);

  const lightAccentHtml = await renderConfirmationEmail({
    attendeeName: "Ada",
    eventName: "Test Event",
    brand: { name: "Sun Club", accentColor: "#facc15" },
    refundPolicyUrl: null,
    ticketUrl: "https://huia.test/t/token",
    calendarLinks: null,
  });

  expectSharedShell(lightAccentHtml, "#facc15");
  expect(lightAccentHtml).toContain(`color:${rgb(ACCENT_DARK_FOREGROUND)}`);

  const midToneAccentHtml = await renderConfirmationEmail({
    attendeeName: "Ada",
    eventName: "Test Event",
    brand: { name: "Midtone Club", accentColor: "#7a7a7a" },
    refundPolicyUrl: null,
    ticketUrl: "https://huia.test/t/token",
    calendarLinks: null,
  });

  expectSharedShell(midToneAccentHtml, "#7a7a7a");
  expect(midToneAccentHtml).toContain(`color:${rgb("#000000")}`);

  const codeOnlyHtml = await renderVerificationCodeEmail({
    code: "123456",
    eventName: "Test Event",
    expiresInMinutes: 15,
    brand: { name: "Teal Club", accentColor: "#0e7490" },
  });

  expect(codeOnlyHtml).toMatch(
    /<td[^>]*height="4"[^>]*style="[^"]*height:4px[^"]*background-color:rgb\(14,116,144\)[^"]*"[^>]*>(?:&nbsp;|\u00A0)<\/td>/,
  );
});

test("emailButtonForeground meets WCAG AA 4.5:1 across a coarse sRGB grid", () => {
  for (let r = 0; r <= 255; r += 15) {
    for (let g = 0; g <= 255; g += 15) {
      for (let b = 0; b <= 255; b += 15) {
        const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
        const fg = emailButtonForeground(hex);

        expect(contrastRatio(hex, fg)).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test("a template token split across formatted text nodes is left literal", async () => {
  const html = await renderBroadcastEmail({
    subject: "Update",
    body: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "{{ na", marks: [{ type: "bold" }] },
            { type: "text", text: "me }}" },
          ],
        },
      ],
    },
    vars: { name: "Ada" },
    brand: BRAND,
    eventName: "Meetup",
  });

  expect(html).toContain("<strong>{{ na</strong>me }}");
  expect(html).not.toContain("Ada");
});

test("a notification email links its button and fallback to the dashboard", async () => {
  const url = "https://huia.test/dashboard?event=1&tab=registrations";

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
    brand: { name: "Club" },
    contactEmail: "help@example.com",
    ticketUrl: "https://huia.test/t/token",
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
    brand: { name: "Club" },
    contactEmail: "help@example.com",
    outcome: "refund_failed",
  });

  expect(message.subject).toContain("refund needs attention");
  expect(message.html).toContain("help@example.com");
  expect(message.html).not.toContain("5–10 days");
});
