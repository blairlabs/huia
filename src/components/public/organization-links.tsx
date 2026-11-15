import { GlobeIcon } from "lucide-react";
import type { ComponentProps, ComponentType } from "react";
import type { Doc } from "@/convex/_generated/dataModel";
import { EntityAvatar } from "@/components/entity-avatar";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import { ORGANIZATION_LINK_LABELS, type OrganizationLinkPlatform } from "@/shared/organisations";

type LinkOrg = Pick<Doc<"organizations">, "links">;

function FacebookIcon(props: ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M14 22v-9h3l.5-4H14V7c0-1.2.4-2 2-2h2V1.4A26 26 0 0 0 15 1c-3 0-5 1.8-5 5v3H7v4h3v9Z" />
    </svg>
  );
}

function DiscordIcon(props: ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M20.3 4.4a20 20 0 0 0-5-1.5l-.6 1.2a18 18 0 0 0-5.4 0l-.6-1.2a20 20 0 0 0-5 1.5C.5 9.2-.3 13.9.1 18.5a20 20 0 0 0 6.2 3.1l1.3-2.1-2-1a13 13 0 0 0 12.8 0l-2 1 1.3 2.1a20 20 0 0 0 6.2-3.1c.5-5.3-.9-10-3.6-14.1ZM8 15.8c-1.2 0-2.1-1.1-2.1-2.5s.9-2.5 2.1-2.5 2.2 1.1 2.1 2.5c0 1.4-.9 2.5-2.1 2.5Zm8 0c-1.2 0-2.1-1.1-2.1-2.5s.9-2.5 2.1-2.5 2.2 1.1 2.1 2.5c0 1.4-.9 2.5-2.1 2.5Z" />
    </svg>
  );
}

function TiktokIcon(props: ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M16 1h-4v15a3 3 0 1 1-3-3v-4a7 7 0 1 0 7 7V8a10 10 0 0 0 6 2V6a6 6 0 0 1-6-5Z" />
    </svg>
  );
}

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

const ORGANIZATION_LINK_ICONS: Record<
  OrganizationLinkPlatform,
  ComponentType<ComponentProps<"svg">>
> = {
  website: GlobeIcon,
  instagram: InstagramIcon,
  x: XIcon,
  linkedin: LinkedinIcon,
  facebook: FacebookIcon,
  discord: DiscordIcon,
  tiktok: TiktokIcon,
};

export function OrganizationLinks({ org, className }: { org: LinkOrg; className?: string }) {
  if (org.links.length === 0) return null;

  return (
    <Row gap={2} className={cn("flex-wrap", className)}>
      {org.links.map(({ id, platform, url }) => {
        const Icon = ORGANIZATION_LINK_ICONS[platform];
        const label = `${ORGANIZATION_LINK_LABELS[platform]}: ${url}`;

        return (
          <a
            key={id}
            href={url}
            target="_blank"
            rel="noopener noreferrer me"
            aria-label={`${label} (opens in a new tab)`}
            title={label}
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

export function OrganizationFollow({
  org,
  title,
  className,
}: {
  org: LinkOrg & Pick<Doc<"organizations">, "_id" | "name"> & { iconUrl: string | null };
  title: string;
  className?: string;
}) {
  if (org.links.length === 0) return null;

  return (
    <Stack gap={3} className={className}>
      <Row gap={3} className="min-w-0">
        <EntityAvatar seed={org._id} name={org.name} src={org.iconUrl} size={36} />
        <Stack gap={0} className="min-w-0">
          <Text variant="caption" as="span">
            {title}
          </Text>
          <span className="truncate font-medium">{org.name}</span>
        </Stack>
      </Row>
      <OrganizationLinks org={org} />
    </Stack>
  );
}
