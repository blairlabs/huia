import { render } from "react-email";
import { EmailLayout, Paragraph, PrimaryButton } from "@/convex/communications/emails/layout";

export async function renderTicketValidityEmail(args: {
  attendeeName: string;
  eventName: string;
  orgName: string;
  ticketUrl: string;
  contactEmail: string | null;
  status: "active" | "suspended" | "void";
}) {
  const messages = {
    active: { heading: "Ticket restored", explanation: "Your ticket permits entry again." },
    suspended: {
      heading: "Ticket suspended",
      explanation:
        "Your payment is disputed, so your ticket does not permit entry while the organiser reviews it.",
    },
    void: { heading: "Ticket void", explanation: "Your ticket no longer permits entry." },
  };

  const { heading, explanation } = messages[args.status];

  return {
    subject: `${heading}: ${args.eventName}`,
    html: await render(
      <EmailLayout preview={`${heading} for ${args.eventName}`} heading={heading}>
        <Paragraph>Hi {args.attendeeName},</Paragraph>
        <Paragraph>{explanation}</Paragraph>
        <Paragraph>Event: {args.eventName}</Paragraph>
        <Paragraph>
          Contact {args.orgName}
          {args.contactEmail ? ` at ${args.contactEmail}` : " through the event page"} with any
          questions.
        </Paragraph>
        <PrimaryButton href={args.ticketUrl}>View ticket status</PrimaryButton>
      </EmailLayout>,
    ),
  };
}
