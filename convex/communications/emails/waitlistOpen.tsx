import { render } from "react-email";
import { EmailLayout, Paragraph, PrimaryButton } from "@/convex/communications/emails/layout";

interface WaitlistOpenEmailProps {
  recipientName: string;
  eventName: string;
  orgName: string;
  registrationUrl: string;
}

function WaitlistOpenEmail({
  recipientName,
  eventName,
  orgName,
  registrationUrl,
}: WaitlistOpenEmailProps) {
  return (
    <EmailLayout preview={`Registration is open for ${eventName}`} heading="Registration is open">
      <Paragraph>Hi {recipientName},</Paragraph>
      <Paragraph>
        Good news — <strong>{eventName}</strong>, hosted by {orgName}, is now ready for
        registrations. You joined the waitlist, so you can register now.
      </Paragraph>
      <PrimaryButton href={registrationUrl}>Register now</PrimaryButton>
    </EmailLayout>
  );
}

export function renderWaitlistOpenEmail(props: WaitlistOpenEmailProps): Promise<string> {
  return render(<WaitlistOpenEmail {...props} />);
}
