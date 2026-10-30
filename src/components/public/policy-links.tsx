import type { ReactNode } from "react";
import { Row } from "@/components/layout";
import { cn } from "@/lib/utils";

type PolicyOrg = {
  termsUrl?: string | null;
  privacyUrl?: string | null;
  refundPolicyUrl?: string | null;
};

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
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(
        "text-sm underline underline-offset-4 transition-colors hover:text-foreground",
        className,
      )}
    >
      {children}
    </a>
  );
}

export function PolicyLinks({
  org,
  className,
  showRefundPolicy = true,
}: {
  org: PolicyOrg;
  className?: string;
  showRefundPolicy?: boolean;
}) {
  const links = [
    org.termsUrl ? { href: org.termsUrl, label: "Event terms and conditions" } : null,
    org.privacyUrl ? { href: org.privacyUrl, label: "Events privacy policy" } : null,
    showRefundPolicy && org.refundPolicyUrl
      ? { href: org.refundPolicyUrl, label: "Refund policy" }
      : null,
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
