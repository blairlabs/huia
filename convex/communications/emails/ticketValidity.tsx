import { render } from "react-email";
import type { EmailBrand } from "@/convex/lib/emailBrand";
import { EmailLayout, Paragraph, PrimaryButton } from "@/convex/communications/emails/layout";

/** Render the subject and HTML body explaining that a Participant's Ticket was restored, suspended, or voided. */
export async function renderTicketValidityEmail(args: {
  attendeeName: string;
  eventName: string;
  brand: EmailBrand;
  ticketUrl: string;
  contactEmail: string | null;
  status: "active" | "suspended" | "void";
}) {
  const messages = {
    active: { heading: "Ticket restored", explanation: "Your ticket permits entry again." },
    suspended: {
      heading: "Ticket suspended",
      explanation:
        "Your payment is disputed, so your ticket does not permit entry while the organisation reviews it.",
    },
    void: { heading: "Ticket void", explanation: "Your ticket no longer permits entry." },
  };

  const { heading, explanation } = messages[args.status];

  return {
    subject: `${heading}: ${args.eventName}`,
    html: await render(
      <EmailLayout
        brand={args.brand}
        preview={`${heading} for ${args.eventName}`}
        heading={heading}
      >
        <Paragraph>Hi {args.attendeeName},</Paragraph>
        <Paragraph>{explanation}</Paragraph>
        <Paragraph>Event: {args.eventName}</Paragraph>
        <Paragraph>
          Contact {args.brand.name}
          {args.contactEmail ? ` at ${args.contactEmail}` : " through the event page"} with any
          questions.
        </Paragraph>
        <PrimaryButton href={args.ticketUrl}>View ticket status</PrimaryButton>
      </EmailLayout>,
    ),
  };
}
