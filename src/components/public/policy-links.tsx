import type { ReactNode } from "react";
import type { Doc } from "@/convex/_generated/dataModel";
import { Row } from "@/components/layout";
import { TextLink } from "@/components/text-link";
import { cn } from "@/lib/utils";

type PolicyOrg = Pick<Doc<"organizations">, "termsUrl" | "privacyUrl" | "refundPolicyUrl">;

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
    <TextLink
      underline="always"
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn("text-sm", className)}
    >
      {children}
    </TextLink>
  );
}

export function PolicyLinks({ org, className }: { org: PolicyOrg; className?: string }) {
  const links = [
    org.termsUrl ? { href: org.termsUrl, label: "Event terms and conditions" } : null,
    org.privacyUrl ? { href: org.privacyUrl, label: "Events privacy policy" } : null,
    org.refundPolicyUrl ? { href: org.refundPolicyUrl, label: "Refund policy" } : null,
  ].filter((link): link is { href: string; label: string } => link !== null);

  if (links.length === 0) return null;

  return (
    <Row gap={4} className={className}>
      {links.map((link) => (
        <PolicyLink key={link.href} href={link.href}>
          {link.label}
        </PolicyLink>
      ))}
    </Row>
  );
}
