import { render } from "react-email";
import type { EmailBrand } from "@/convex/lib/emailBrand";
import { EmailLayout, Paragraph } from "@/convex/communications/emails/layout";

/** Render the subject and HTML body for a Checkout refund or refund-failure email. */
export async function renderCheckoutRefundEmail(args: {
  attendeeName: string;
  eventName: string;
  brand: EmailBrand;
  contactEmail: string | null;
  outcome: "refunded" | "refund_failed";
}) {
  const heading =
    args.outcome === "refunded" ? "Your payment has been refunded" : "Your refund needs attention";

  const message =
    args.outcome === "refunded"
      ? "We couldn't issue a ticket, so your payment has been refunded in full. It can take 5–10 days to reach your account."
      : "We couldn't issue a ticket and couldn't complete your refund. Contact the organisation with your payment details.";

  return {
    subject: `${heading}: ${args.eventName}`,
    html: await render(
      <EmailLayout
        brand={args.brand}
        heading={heading}
        preview={`${heading} for ${args.eventName}`}
      >
        <Paragraph>Hi {args.attendeeName},</Paragraph>
        <Paragraph>{message}</Paragraph>
        <Paragraph>Event: {args.eventName}</Paragraph>
        <Paragraph>
          Contact {args.brand.name}
          {args.contactEmail ? ` at ${args.contactEmail}` : " through their website"} with any
          questions.
        </Paragraph>
      </EmailLayout>,
    ),
  };
}
