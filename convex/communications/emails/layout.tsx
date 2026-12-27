import type { ReactNode } from "react";
import {
  Body,
  Button,
  Column,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Tailwind,
  Text,
} from "react-email";
import type { EmailBrand } from "@/convex/lib/emailBrand";
import { cutText } from "@/shared/cut-text";
import { emailTailwindConfigFor } from "@/convex/communications/emails/emailTheme";

/** React Email cuts longer previews itself, through the middle of an emoji. */
const PREVIEW_MAX_CHARS = 200;

function BrandHeader({ brand }: { brand: EmailBrand }) {
  if (brand.logoUrl) {
    return (
      <Section className="mb-5">
        <Img
          src={brand.logoUrl}
          alt={brand.name}
          height="36"
          className="block h-auto max-h-9 w-auto max-w-full"
        />
      </Section>
    );
  }

  if (brand.iconUrl) {
    return (
      <Section className="mb-5">
        <Row>
          <Column className="w-8 align-middle">
            <Img
              src={brand.iconUrl}
              alt=""
              width="24"
              height="24"
              className="block h-6 w-6 rounded"
            />
          </Column>
          <Column className="align-middle">
            <Text className="m-0 text-sm font-semibold text-foreground">{brand.name}</Text>
          </Column>
        </Row>
      </Section>
    );
  }

  return (
    <Section className="mb-5">
      <Text className="m-0 text-sm font-semibold text-foreground">{brand.name}</Text>
    </Section>
  );
}

/** Shared React Email shell with Organisation accent bar, logo/icon header, optional heading, and optional footer. */
export function EmailLayout({
  brand,
  preview,
  heading,
  footer,
  children,
}: {
  brand: EmailBrand;
  preview: string;
  heading?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Html lang="en">
      <Tailwind config={emailTailwindConfigFor(brand.accentColor)}>
        <Head />
        <Preview>{cutText(preview, PREVIEW_MAX_CHARS)}</Preview>
        <Body className="m-0 bg-muted px-4 py-6 font-sans text-foreground">
          <Container className="max-w-email overflow-hidden border border-solid border-border bg-background">
            <Section>
              <Row>
                <Column className="h-1 bg-primary text-[1px] leading-[4px]" height="4" align="left">
                  &nbsp;
                </Column>
              </Row>
            </Section>
            <Section className="p-6">
              <BrandHeader brand={brand} />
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
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}

/** Standard body-copy paragraph styled for transactional and Campaign emails. */
export function Paragraph({ children }: { children: ReactNode }) {
  return <Text className="m-0 mb-3 text-base text-foreground">{children}</Text>;
}

/** Accent-styled call-to-action button accompanied by a copyable fallback URL. */
export function PrimaryButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section className="mt-6">
      <Button
        href={href}
        className="rounded-lg bg-primary px-5 py-3 text-base text-primary-foreground no-underline"
      >
        {children}
      </Button>
      <Text className="m-0 mt-4 text-xs leading-5 text-muted-foreground">
        If the button doesn&apos;t work, copy this link: <MutedLink href={href} />
      </Text>
    </Section>
  );
}

/** Muted small-print paragraph for email footers. */
export function FooterText({ children }: { children: ReactNode }) {
  return <Text className="m-0 mb-2 text-xs leading-5 text-muted-foreground">{children}</Text>;
}

/** Underlined, break-all muted URL link for footers and fallback button links. */
export function MutedLink({ href }: { href: string }) {
  return (
    <Link href={href} className="text-xs break-all text-muted-foreground underline">
      {href}
    </Link>
  );
}
