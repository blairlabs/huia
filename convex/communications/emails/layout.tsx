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
  Tailwind,
  Text,
} from "react-email";
import { emailTailwindConfig } from "@/convex/communications/emails/emailTheme";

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
      <Tailwind config={emailTailwindConfig}>
        <Head />
        <Preview>{preview}</Preview>
        <Body className="bg-muted font-sans text-foreground">
          <Container className="max-w-email p-6">
            {heading ? (
              <Heading as="h1" className="m-0 mb-4 text-xl">
                {heading}
              </Heading>
            ) : null}
            {children}
            {footer ? (
              <>
                <Hr className="mt-6 mb-4 border-t-border" />
                {footer}
              </>
            ) : null}
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}

export function Paragraph({ children }: { children: ReactNode }) {
  return <Text className="m-0 mb-3 text-base text-foreground">{children}</Text>;
}

export function PrimaryButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section className="my-6">
      <Button
        href={href}
        className="rounded-lg bg-foreground px-5 py-3 text-base text-background no-underline"
      >
        {children}
      </Button>
      <Text className="m-0 mt-4 text-xs leading-5 text-muted-foreground">
        If the button doesn&apos;t work, copy this link: <MutedLink href={href} />
      </Text>
    </Section>
  );
}

export function FooterText({ children }: { children: ReactNode }) {
  return <Text className="m-0 mb-2 text-xs leading-5 text-muted-foreground">{children}</Text>;
}

export function MutedLink({ href }: { href: string }) {
  return (
    <Link href={href} className="text-xs break-all text-muted-foreground underline">
      {href}
    </Link>
  );
}
