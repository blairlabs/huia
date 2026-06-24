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

export interface ConfirmationEmailProps {
  attendeeName: string;
  eventName: string;
  orgName: string;
  ticketUrl: string;
}

export function ConfirmationEmail({
  attendeeName,
  eventName,
  orgName,
  ticketUrl,
}: ConfirmationEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>{`Your ticket for ${eventName}`}</Preview>
      <Body style={{ backgroundColor: "#f4f4f5", fontFamily: "sans-serif" }}>
        <Container style={{ padding: "24px", maxWidth: "480px" }}>
          <Heading style={{ fontSize: "20px" }}>You're registered!</Heading>
          <Text>Hi {attendeeName},</Text>
          <Text>
            Thanks for registering for <strong>{eventName}</strong>, hosted by {orgName}. Your
            ticket is ready — open it to see your QR code for check-in on the day.
          </Text>
          <Section style={{ margin: "24px 0" }}>
            <Button
              href={ticketUrl}
              style={{
                backgroundColor: "#18181b",
                color: "#ffffff",
                padding: "12px 20px",
                borderRadius: "8px",
                textDecoration: "none",
              }}
            >
              View your ticket
            </Button>
          </Section>
          <Text style={{ color: "#71717a", fontSize: "12px" }}>
            If the button doesn't work, copy this link: {ticketUrl}
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

export function renderConfirmationEmail(props: ConfirmationEmailProps): Promise<string> {
  return render(<ConfirmationEmail {...props} />);
}
