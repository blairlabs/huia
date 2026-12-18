import type { ReactNode } from "react";
import type { Doc } from "@/convex/_generated/dataModel";
import { Container, Stack } from "@/components/layout";
import { TextLink } from "@/components/text-link";
import { EVENT_FEED_PATH } from "@/lib/seo";
import { cn } from "@/lib/utils";

type PolicyOrg = Pick<Doc<"organizations">, "termsUrl" | "privacyUrl" | "refundPolicyUrl">;

/** External policy link opening in a new tab (`target="_blank"`, `rel="noreferrer"`). */
export function PolicyLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <TextLink href={href} target="_blank" rel="noreferrer" className={cn("text-sm", className)}>
      {children}
    </TextLink>
  );
}

/** Footer displaying the Organisation's configured Policy links and an optional RSS Event feed link, returning `null` when neither is present. */
export function PolicyFooter({
  org,
  size,
  showEventFeed,
}: {
  org: PolicyOrg;
  size: "5xl" | "6xl";
  showEventFeed?: boolean;
}) {
  const links = [
    org.termsUrl ? { href: org.termsUrl, label: "Event terms and conditions" } : null,
    org.privacyUrl ? { href: org.privacyUrl, label: "Events privacy policy" } : null,
    org.refundPolicyUrl ? { href: org.refundPolicyUrl, label: "Refund policy" } : null,
  ].filter((link): link is { href: string; label: string } => link !== null);

  if (links.length === 0 && !showEventFeed) return null;

  return (
    <Container as="footer" size={size} className="relative pt-0">
      <Stack
        gap={2}
        className="items-start text-muted-foreground sm:flex-row sm:items-center sm:gap-4"
      >
        {links.map((link) => (
          <PolicyLink key={link.href} href={link.href}>
            {link.label}
          </PolicyLink>
        ))}
        {showEventFeed ? (
          <TextLink href={EVENT_FEED_PATH} className="text-sm sm:ml-auto">
            RSS feed
          </TextLink>
        ) : null}
      </Stack>
    </Container>
  );
}
