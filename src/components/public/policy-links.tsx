import { Row } from "@/components/layout";

type PolicyOrg = { termsUrl?: string | null; privacyUrl?: string | null };

/**
 * The organisation's policy links. Lectern does not render the policy body: each link
 * opens the organisation's own page in a new tab. Empty fields hide their link.
 */
export function PolicyLinks({ org, className }: { org: PolicyOrg; className?: string }) {
  const links = [
    org.termsUrl ? { href: org.termsUrl, label: "Event terms and conditions" } : null,
    org.privacyUrl ? { href: org.privacyUrl, label: "Events privacy policy" } : null,
  ].filter((link): link is { href: string; label: string } => link !== null);

  if (links.length === 0) return null;

  return (
    <Row gap={4} className={className}>
      {links.map((link) => (
        <a
          key={link.href}
          href={link.href}
          target="_blank"
          rel="noreferrer"
          className="text-sm underline underline-offset-4 transition-colors hover:text-foreground"
        >
          {link.label}
        </a>
      ))}
    </Row>
  );
}
