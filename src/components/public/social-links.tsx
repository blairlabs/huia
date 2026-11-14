import { GlobeIcon } from "lucide-react";
import type { ComponentProps, ComponentType } from "react";
import type { Doc } from "@/convex/_generated/dataModel";
import { Row } from "@/components/layout";
import { cn } from "@/lib/utils";
import {
  SOCIAL_LINK_FIELDS,
  SOCIAL_LINK_LABELS,
  type SocialLinkField,
} from "@/shared/organisations";

type SocialOrg = Pick<Doc<"organizations">, SocialLinkField>;

function XIcon(props: ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
    </svg>
  );
}

function InstagramIcon(props: ComponentProps<"svg">) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <rect x="2" y="2" width="20" height="20" rx="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

function LinkedinIcon(props: ComponentProps<"svg">) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
      <rect x="2" y="9" width="4" height="12" />
      <circle cx="4" cy="4" r="2" />
    </svg>
  );
}

const SOCIAL_LINK_ICONS: Record<SocialLinkField, ComponentType<ComponentProps<"svg">>> = {
  websiteUrl: GlobeIcon,
  instagramUrl: InstagramIcon,
  xUrl: XIcon,
  linkedinUrl: LinkedinIcon,
};

export function SocialLinks({ org, className }: { org: SocialOrg; className?: string }) {
  const links = SOCIAL_LINK_FIELDS.flatMap((field) => {
    const href = org[field];

    return href ? [{ field, href }] : [];
  });

  if (links.length === 0) return null;

  return (
    <Row gap={2} className={className}>
      {links.map(({ field, href }) => {
        const Icon = SOCIAL_LINK_ICONS[field];

        return (
          <a
            key={field}
            href={href}
            target="_blank"
            rel="noopener noreferrer me"
            aria-label={`${SOCIAL_LINK_LABELS[field]} (opens in a new tab)`}
            title={SOCIAL_LINK_LABELS[field]}
            className={cn(
              "flex size-9 items-center justify-center rounded-full border bg-card text-foreground/80 transition-colors",
              "hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            )}
          >
            <Icon className="size-4" aria-hidden />
          </a>
        );
      })}
    </Row>
  );
}
