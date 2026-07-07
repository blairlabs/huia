import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import { render } from "@react-email/components";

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
    <Html>
      <Head />
      <Preview>{`Registration is open for ${eventName}`}</Preview>
      <Body style={{ backgroundColor: "#f4f4f5", fontFamily: "sans-serif" }}>
        <Container style={{ padding: "24px", maxWidth: "480px" }}>
          <Heading style={{ fontSize: "20px" }}>Registration is open</Heading>
          <Text>Hi {recipientName},</Text>
          <Text>
            Good news — <strong>{eventName}</strong>, hosted by {orgName}, is now ready for
            registrations. You joined the waitlist, so you can register now.
          </Text>
          <Section style={{ margin: "24px 0" }}>
            <Button
              href={registrationUrl}
              style={{
                backgroundColor: "#18181b",
                color: "#ffffff",
                padding: "12px 20px",
                borderRadius: "8px",
                textDecoration: "none",
              }}
            >
              Register now
            </Button>
          </Section>
          <Text style={{ color: "#71717a", fontSize: "12px" }}>
            If the button doesn't work, copy this link: {registrationUrl}
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

export function renderWaitlistOpenEmail(props: WaitlistOpenEmailProps): Promise<string> {
  return render(<WaitlistOpenEmail {...props} />);
}
