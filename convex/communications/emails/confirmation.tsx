import { Link, render, Text } from "react-email";
import type { EmailBrand } from "@/convex/lib/emailBrand";
import type { EventCalendarLinks } from "@/shared/event-calendar-links";
import {
  EmailLayout,
  FooterText,
  MutedLink,
  Paragraph,
  PrimaryButton,
} from "@/convex/communications/emails/layout";

interface ConfirmationEmailProps {
  attendeeName: string;
  eventName: string;
  brand: EmailBrand;
  refundPolicyUrl: string | null;
  ticketUrl: string;
  calendarLinks: EventCalendarLinks | null;
  receiptUrl?: string | null;
}

function CalendarLinks({ links }: { links: EventCalendarLinks }) {
  return (
    <Text className="m-0 mt-4 text-sm text-muted-foreground">
      Add to calendar:{" "}
      <Link href={links.google} className="text-foreground underline">
        Google Calendar
      </Link>{" "}
      <Link href={links.outlook} className="text-foreground underline">
        Outlook
      </Link>
    </Text>
  );
}

function ConfirmationEmail({
  attendeeName,
  eventName,
  brand,
  refundPolicyUrl,
  ticketUrl,
  calendarLinks,
  receiptUrl,
}: ConfirmationEmailProps) {
  return (
    <EmailLayout
      brand={brand}
      preview={`Your ticket for ${eventName}`}
      heading="You're registered!"
      footer={
        refundPolicyUrl ? (
          <FooterText>
            Refund policy: <MutedLink href={refundPolicyUrl} />
          </FooterText>
        ) : null
      }
    >
      <Paragraph>Hi {attendeeName},</Paragraph>
      <Paragraph>
        Thanks for registering for <strong>{eventName}</strong>, hosted by {brand.name}. Your ticket
        is ready — open it to see your QR code for check-in on the day.
      </Paragraph>
      <PrimaryButton href={ticketUrl}>View your ticket</PrimaryButton>
      {calendarLinks ? <CalendarLinks links={calendarLinks} /> : null}
      {receiptUrl ? (
        <Paragraph>
          <Link href={receiptUrl} className="text-foreground underline">
            View your payment receipt
          </Link>
        </Paragraph>
      ) : null}
    </EmailLayout>
  );
}

export function renderConfirmationEmail(props: ConfirmationEmailProps): Promise<string> {
  return render(<ConfirmationEmail {...props} />);
}
