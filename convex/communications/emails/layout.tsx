import type { ReactNode } from "react";
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "react-email";

const BACKGROUND = "#f4f4f5";
const INK = "#18181b";
const MUTED = "#71717a";
const RULE = "#e4e4e7";
const CONTAINER_WIDTH = "480px";

const mutedText = { color: MUTED, fontSize: "12px", lineHeight: "20px", margin: "0 0 8px" };

export function EmailLayout({
  preview,
  heading,
  footer,
  children,
}: {
  preview: string;
  heading?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: BACKGROUND, color: INK, fontFamily: "sans-serif" }}>
        <Container style={{ padding: "24px", maxWidth: CONTAINER_WIDTH }}>
          {heading ? (
            <Heading as="h1" style={{ fontSize: "20px", lineHeight: "28px", margin: "0 0 16px" }}>
              {heading}
            </Heading>
          ) : null}
          {children}
          {footer ? (
            <>
              <Hr style={{ borderColor: RULE, margin: "24px 0 16px" }} />
              {footer}
            </>
          ) : null}
        </Container>
      </Body>
    </Html>
  );
}

export function Paragraph({ children }: { children: ReactNode }) {
  return (
    <Text style={{ color: INK, fontSize: "15px", lineHeight: "24px", margin: "0 0 12px" }}>
      {children}
    </Text>
  );
}

export function PrimaryButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: "24px 0" }}>
      <Button
        href={href}
        style={{
          backgroundColor: INK,
          color: "#ffffff",
          fontSize: "15px",
          padding: "12px 20px",
          borderRadius: "8px",
          textDecoration: "none",
        }}
      >
        {children}
      </Button>
      <Text style={{ ...mutedText, margin: "16px 0 0" }}>
        If the button doesn&apos;t work, copy this link: <MutedLink href={href} />
      </Text>
    </Section>
  );
}

export function FooterText({ children }: { children: ReactNode }) {
  return <Text style={mutedText}>{children}</Text>;
}

export function MutedLink({ href }: { href: string }) {
  return (
    <Link href={href} style={{ color: MUTED, textDecoration: "underline", wordBreak: "break-all" }}>
      {href}
    </Link>
  );
}
