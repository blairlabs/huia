import { render, Text } from "react-email";
import { EmailLayout, FooterText, Paragraph } from "@/convex/communications/emails/layout";

interface VerificationCodeEmailProps {
  code: string;
  eventName: string;
  orgName: string;
  expiresInMinutes: number;
}

export function verificationCodeEmailSubject(code: string, eventName: string): string {
  return `${code} is your Verification code for ${eventName}`;
}

function VerificationCodeEmail({
  code,
  eventName,
  orgName,
  expiresInMinutes,
}: VerificationCodeEmailProps) {
  return (
    <EmailLayout
      preview={verificationCodeEmailSubject(code, eventName)}
      heading="Your Verification code"
      footer={
        <FooterText>
          {`You're receiving this because someone entered this address on ${orgName}'s page for ${eventName}. If it wasn't you, ignore this email.`}
        </FooterText>
      }
    >
      <Paragraph>
        Enter this code to confirm your email for <strong>{eventName}</strong>, hosted by {orgName}.
      </Paragraph>
      <Text className="my-4 text-3xl font-bold tracking-widest">{code}</Text>
      <Paragraph>{`The code expires in ${expiresInMinutes} minutes.`}</Paragraph>
    </EmailLayout>
  );
}

export function renderVerificationCodeEmail(props: VerificationCodeEmailProps): Promise<string> {
  return render(<VerificationCodeEmail {...props} />);
}
