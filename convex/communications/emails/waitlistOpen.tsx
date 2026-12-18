import { render } from "react-email";
import type { EmailBrand } from "@/convex/lib/emailBrand";
import { EmailLayout, Paragraph, PrimaryButton } from "@/convex/communications/emails/layout";
import type { WaitlistEmailReason } from "@/convex/lib/waitlistEmails";

interface WaitlistOpenEmailProps {
  reason: WaitlistEmailReason;
  recipientName: string;
  eventName: string;
  brand: EmailBrand;
  registrationUrl: string;
}

/** Builds the email subject for a Waitlist Entry based on why the Event opened. */
export function waitlistOpenEmailSubject(reason: WaitlistEmailReason, eventName: string): string {
  return reason === "spot-opened"
    ? `A spot has opened for ${eventName}`
    : `Registration is open for ${eventName}`;
}

function WaitlistOpenMessage({
  reason,
  eventName,
  orgName,
}: Pick<WaitlistOpenEmailProps, "reason" | "eventName"> & { orgName: string }) {
  if (reason === "spot-opened") {
    return (
      <Paragraph>
        A spot has opened for <strong>{eventName}</strong>, hosted by {orgName}. You joined the
        waitlist, so we&apos;re letting you know. Spots go to whoever registers first.
      </Paragraph>
    );
  }

  return (
    <Paragraph>
      Good news — <strong>{eventName}</strong>, hosted by {orgName}, is now ready for registrations.
      You joined the waitlist, so you can register now.
    </Paragraph>
  );
}

function WaitlistOpenEmail({
  reason,
  recipientName,
  eventName,
  brand,
  registrationUrl,
}: WaitlistOpenEmailProps) {
  return (
    <EmailLayout
      brand={brand}
      preview={waitlistOpenEmailSubject(reason, eventName)}
      heading={reason === "spot-opened" ? "A spot has opened" : "Registration is open"}
    >
      <Paragraph>Hi {recipientName},</Paragraph>
      <WaitlistOpenMessage reason={reason} eventName={eventName} orgName={brand.name} />
      <PrimaryButton href={registrationUrl}>Register now</PrimaryButton>
    </EmailLayout>
  );
}

/** Renders the HTML email notifying a Waitlist Entry that Registration is open or a spot opened. */
export function renderWaitlistOpenEmail(props: WaitlistOpenEmailProps): Promise<string> {
  return render(<WaitlistOpenEmail {...props} />);
}
