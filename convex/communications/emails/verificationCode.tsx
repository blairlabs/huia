import { render, Text } from "react-email";
import type { EmailBrand } from "@/convex/lib/emailBrand";
import { EmailLayout, FooterText, Paragraph } from "@/convex/communications/emails/layout";

interface VerificationCodeEmailProps {
  code: string;
  eventName: string;
  brand: EmailBrand;
  expiresInMinutes: number;
}

/** Format the subject line for a public Event Verification code email. */
export function verificationCodeEmailSubject(code: string, eventName: string): string {
  return `${code} is your verification code for ${eventName}`;
}

function VerificationCodeEmail({
  code,
  eventName,
  brand,
  expiresInMinutes,
}: VerificationCodeEmailProps) {
  return (
    <EmailLayout
      brand={brand}
      preview={verificationCodeEmailSubject(code, eventName)}
      heading="Your verification code"
      footer={
        <FooterText>
          {`You're receiving this because someone entered this address on ${brand.name}'s page for ${eventName}. If it wasn't you, ignore this email.`}
        </FooterText>
      }
    >
      <Paragraph>
        Enter this code to confirm your email for <strong>{eventName}</strong>, hosted by{" "}
        {brand.name}.
      </Paragraph>
      <Text className="my-4 text-3xl font-bold tracking-widest">{code}</Text>
      <Paragraph>{`The code expires in ${expiresInMinutes} minutes.`}</Paragraph>
    </EmailLayout>
  );
}

/** Render the HTML body for a public Event Verification code email with its expiry in minutes. */
export function renderVerificationCodeEmail(props: VerificationCodeEmailProps): Promise<string> {
  return render(<VerificationCodeEmail {...props} />);
}
