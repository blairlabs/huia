import { render } from "react-email";
import type { EmailBrand } from "@/convex/lib/emailBrand";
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
}

function ConfirmationEmail({
  attendeeName,
  eventName,
  brand,
  refundPolicyUrl,
  ticketUrl,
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
    </EmailLayout>
  );
}

export function renderConfirmationEmail(props: ConfirmationEmailProps): Promise<string> {
  return render(<ConfirmationEmail {...props} />);
}
